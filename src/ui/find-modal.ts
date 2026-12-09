import { Modal, Notice, type App, type Editor, type TFile } from 'obsidian';
import { fetchJson } from '../acquire.ts';
import { admits } from '../licence.ts';
import type PublicoPlugin from '../main.ts';
import type { CommitMode } from '../main.ts';
import { findCandidates } from '../providers/wikimedia.ts';
import { rank } from '../rank.ts';
import type { Role } from '../record.ts';
import type { Candidate, LicenceClass, MatchSource } from '../types.ts';

const OPEN: LicenceClass[] = ['pd', 'cc0', 'by', 'by-sa'];
const RESTRICTED: LicenceClass[] = ['nc', 'nd'];
const COLUMNS = 5;
const SKELETONS = 10;

const SOURCE: Record<MatchSource, string> = {
  wikidata: 'Wikidata',
  wikipedia: 'Wikipedia',
  depicts: 'Commons, depicts subject',
  creator: 'Commons, made by subject',
  category: 'Commons category',
  search: 'Commons search',
};

function isRestricted(c: Candidate): boolean {
  return c.licenceClass === 'restricted' || c.licenceClass === 'nc' || c.licenceClass === 'nd' || c.licenceClass === 'unknown' || c.licenceClass === 'other';
}

/**
 * One window, one size. The search field holds the subject; the grid is uniform squares;
 * the footer says what is selected. Details appear only when an image is opened.
 */
export class FindModal extends Modal {
  private found: Candidate[] = [];
  private list: Candidate[] = [];
  private wikidata = '';
  private loading = false;
  private error = '';
  private searched = false;
  private selected = 0;
  private run = 0;
  private view: 'grid' | 'detail' = 'grid';
  private gridEl!: HTMLElement;
  private footEl!: HTMLElement;

  constructor(app: App, private plugin: PublicoPlugin, private file: TFile, private editor?: Editor) {
    super(app);
    this.modalEl.addClass('publico-modal');
    this.scope.register([], 'ArrowRight', () => this.move(1));
    this.scope.register([], 'ArrowLeft', () => this.move(-1));
    this.scope.register([], 'ArrowDown', () => this.move(COLUMNS));
    this.scope.register([], 'ArrowUp', () => this.move(-COLUMNS));
    this.scope.register([], 'Escape', () => {
      if (this.view === 'detail') { this.renderGridView(); return false; }
      this.close();
      return false;
    });
  }

  private get nonFree(): boolean {
    return this.plugin.settings.licences.includes('nc');
  }

  private setNonFree(on: boolean): void {
    const rest = this.plugin.settings.licences.filter((l) => !OPEN.includes(l) && !RESTRICTED.includes(l));
    this.plugin.settings.licences = [...OPEN, ...(on ? RESTRICTED : []), ...rest];
    void this.plugin.saveSettings();
  }

  onOpen(): void {
    this.renderGridView();
    void this.search(this.plugin.subject(this.file).title);
  }

  onClose(): void {
    this.run++;
    this.contentEl.empty();
  }

  private move(delta: number): boolean {
    if (this.view !== 'grid' || this.list.length === 0) return true;
    if (document.activeElement instanceof HTMLInputElement && Math.abs(delta) === 1) return true;
    this.selected = Math.max(0, Math.min(this.list.length - 1, this.selected + delta));
    this.renderGrid();
    this.gridEl.querySelector('.is-selected')?.scrollIntoView({ block: 'nearest' });
    return false;
  }

  private async search(text: string, forceSearch = false): Promise<void> {
    const run = ++this.run;
    const title = this.plugin.subject(this.file).title;
    this.loading = true;
    this.error = '';
    this.found = [];
    this.selected = 0;
    this.renderGrid();
    const s = this.plugin.settings;
    try {
      const res = await findCandidates(fetchJson, this.plugin.subject(this.file), {
        lang: s.language, limit: 30, query: text === title ? undefined : text,
        search: forceSearch ? 'always' : s.searchByDefault ? 'auto' : 'never',
        onProgress: (_stage, found) => { if (run === this.run) { this.found = found; this.renderGrid(); } },
      });
      if (run !== this.run) return;
      this.found = res.candidates;
      this.searched = res.searched;
      if (res.wikidata) this.wikidata = res.wikidata;
    } catch (err) {
      if (run !== this.run) return;
      console.error('Publico', err);
      this.error = 'Could not reach Wikimedia.';
    }
    this.loading = false;
    this.renderGrid();
  }

  private renderGridView(): void {
    this.view = 'grid';
    const el = this.contentEl;
    el.empty();
    const input = el.createEl('input', { type: 'text', cls: 'publico-query', attr: { 'aria-label': 'Search', spellcheck: 'false' } });
    input.value = this.plugin.subject(this.file).title;
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (input.value.trim() && input.value.trim() !== this.lastQuery) { this.lastQuery = input.value.trim(); void this.search(this.lastQuery, true); }
        else if (this.list[this.selected]) this.renderDetail(this.list[this.selected]);
      }
      if (e.key === 'ArrowDown') { e.preventDefault(); input.blur(); this.move(0); }
    });
    window.setTimeout(() => { input.focus(); input.select(); }, 0);
    this.lastQuery = input.value;
    this.gridEl = el.createDiv('publico-grid');
    this.footEl = el.createDiv('publico-foot');
    this.renderGrid();
  }

  private lastQuery = '';

  private renderGrid(): void {
    if (this.view !== 'grid' || !this.gridEl) return;
    const grid = this.gridEl;
    grid.empty();
    const { kept } = rank(this.found, this.plugin.subject(this.file).kind);
    const allowed = this.plugin.settings.licences;
    this.list = kept.filter((c) => admits(allowed, c.licenceClass));
    if (this.selected >= this.list.length) this.selected = Math.max(0, this.list.length - 1);

    this.list.forEach((c, i) => {
      const cell = grid.createEl('button', { cls: 'publico-cell' });
      cell.toggleClass('is-selected', i === this.selected);
      cell.setAttr('aria-label', `${c.title}, ${c.licence}`);
      const img = cell.createEl('img', { attr: { src: c.thumbUrl, alt: '', loading: 'lazy' } });
      img.draggable = false;
      img.addEventListener('load', () => cell.addClass('is-loaded'));
      if (isRestricted(c)) cell.createSpan({ cls: 'publico-badge', text: 'Non-free' });
      cell.addEventListener('mouseenter', () => { this.selected = i; this.paintSelection(); this.renderFoot(); });
      cell.addEventListener('click', () => this.renderDetail(c));
    });
    if (this.loading) for (let i = 0; i < Math.max(0, SKELETONS - this.list.length); i++) grid.createDiv('publico-cell is-skeleton');
    if (!this.loading && this.list.length === 0) grid.createDiv({ cls: 'publico-empty', text: this.error || 'Nothing found.' });
    this.renderFoot();
  }

  private paintSelection(): void {
    this.gridEl.querySelectorAll('.publico-cell').forEach((el, i) => el.toggleClass('is-selected', i === this.selected));
  }

  private renderFoot(): void {
    const f = this.footEl;
    if (!f) return;
    f.empty();
    const left = f.createDiv('publico-foot-left');
    const c = this.list[this.selected];
    if (this.loading) left.setText('Searching…');
    else if (c) left.setText(`${c.title} · ${c.licence}`);
    else left.setText(`${this.list.length} images`);

    const right = f.createDiv('publico-foot-right');
    const toggle = right.createEl('button', { cls: 'publico-key', text: this.nonFree ? 'Non-free on' : 'Non-free off' });
    toggle.setAttr('aria-pressed', String(this.nonFree));
    toggle.addEventListener('click', () => { this.setNonFree(!this.nonFree); this.renderGrid(); });
    if (!this.loading && !this.searched) {
      const more = right.createEl('button', { cls: 'publico-key', text: 'Search by name' });
      more.addEventListener('click', () => void this.search(this.lastQuery, true));
    }
    right.createSpan({ text: '↵ open' });
    right.createSpan({ text: 'esc close' });
  }

  private renderDetail(c: Candidate): void {
    this.view = 'detail';
    const el = this.contentEl;
    el.empty();
    const replace = new Set<Role>(['cover']);
    let specimen = this.plugin.settings.specimenBlock;

    const body = el.createDiv('publico-detail');
    const pic = body.createDiv('publico-detail-img');
    pic.createEl('img', { attr: { src: c.thumbUrl, alt: c.description || c.title } });

    const side = body.createDiv('publico-detail-side');
    const dl = side.createEl('dl', { cls: 'publico-record' });
    const row = (k: string, v: string, cls = '') => { if (!v) return; dl.createEl('dt', { text: k }); dl.createEl('dd', { text: v, cls }); };
    row('Title', c.title);
    row('Creator', c.creator);
    row('Date', c.date);
    row('Licence', c.licence, isRestricted(c) ? 'publico-warn' : '');
    row('Size', c.width ? `${c.width} × ${c.height}` : '');
    dl.createEl('dt', { text: 'Source' });
    const src = dl.createEl('dd');
    if (c.sourcePage) src.createEl('a', { text: SOURCE[c.matchedBy], href: c.sourcePage });
    else src.setText(SOURCE[c.matchedBy]);

    const changes = this.plugin.plan(this.file, c, '…', { replace, wikidata: this.wikidata });
    const writes = changes.filter((ch) => ch.action !== 'keep');
    const det = side.createEl('details', { cls: 'publico-changes' });
    det.createEl('summary', { text: `Writes ${writes.length} properties` });
    const ul = det.createDiv();
    for (const ch of writes) {
      const line = ul.createDiv();
      line.createSpan({ text: ch.property });
      line.createSpan({ text: ch.role === 'cover' ? 'new file' : ch.proposed });
    }

    const opt = side.createEl('label', { cls: 'publico-opt' });
    const box = opt.createEl('input', { type: 'checkbox' });
    box.checked = specimen;
    box.addEventListener('change', () => { specimen = box.checked; });
    opt.createSpan({ text: 'Show in note' });

    const go = async (mode: CommitMode) => {
      this.close();
      try {
        await this.plugin.commit(this.file, c, { mode, replace, specimen: mode === 'cover' && specimen, wikidata: this.wikidata, editor: this.editor });
      } catch (err) {
        console.error('Publico', err);
        new Notice('Publico could not save the image.');
      }
    };

    const f = el.createDiv('publico-foot');
    const back = f.createEl('button', { cls: 'publico-key', text: 'Back' });
    back.addEventListener('click', () => this.renderGridView());
    const right = f.createDiv('publico-foot-right');
    right.createEl('button', { cls: 'publico-key', text: 'Download only' }).addEventListener('click', () => void go('download'));
    const primary = right.createEl('button', { cls: 'publico-primary', text: 'Set as cover ↵' });
    primary.addEventListener('click', () => void go('cover'));
    window.setTimeout(() => primary.focus(), 0);
  }
}
