import { Modal, Notice, type App, type Editor, type TFile } from 'obsidian';
import { fetchJson } from '../acquire.ts';
import { admits, LICENCE_LABELS } from '../licence.ts';
import type PublicoPlugin from '../main.ts';
import type { CommitMode } from '../main.ts';
import { findCandidates, type Stage } from '../providers/wikimedia.ts';
import { rank } from '../rank.ts';
import type { Role } from '../record.ts';
import type { Candidate, LicenceClass, MatchSource } from '../types.ts';

const FILTERS: LicenceClass[] = ['pd', 'cc0', 'by', 'by-sa', 'nc', 'nd'];
const FILTER_LABELS: Partial<Record<LicenceClass, string>> = { nc: 'Non-free' };

const SOURCE: Record<MatchSource, string> = {
  wikidata: 'Wikidata',
  wikipedia: 'Wikipedia',
  depicts: 'Shows the subject',
  creator: 'Their work',
  category: 'Commons category',
  search: 'Commons search',
};

const STAGES: { stage: Stage; label: string }[] = [
  { stage: 'wikidata', label: 'Wikidata' },
  { stage: 'wikipedia', label: 'Wikipedia' },
  { stage: 'depicts', label: 'Depicts' },
  { stage: 'creator', label: 'Their work' },
  { stage: 'category', label: 'Commons category' },
];

const SKELETONS = 7;

export class FindModal extends Modal {
  private found: Candidate[] = [];
  private wikidata = '';
  private filters: Set<LicenceClass>;
  private query = '';
  private loading = false;
  private error = '';
  private notes: string[] = [];
  private searched = false;
  private stagesDone = new Set<Stage>();
  private run = 0;
  private gridEl!: HTMLElement;
  private footEl!: HTMLElement;
  private licEl!: HTMLElement;
  private subjectEl!: HTMLElement;

  constructor(app: App, private plugin: PublicoPlugin, private file: TFile, private editor?: Editor) {
    super(app);
    this.filters = new Set(plugin.settings.licences);
    this.modalEl.addClass('publico-modal');
  }

  onOpen(): void {
    this.renderShell();
    void this.search();
  }

  onClose(): void {
    this.run++;
    this.contentEl.empty();
  }

  private subjectLine(): string {
    const s = this.plugin.subject(this.file);
    const qid = s.wikidata || this.wikidata;
    const lang = s.wikipediaLang || this.plugin.settings.language;
    return [s.title, qid, `${lang} Wikipedia`].filter(Boolean).join(' · ');
  }

  private async search(manual?: string, forceSearch = false): Promise<void> {
    const run = ++this.run;
    this.loading = true;
    this.error = '';
    this.found = [];
    this.notes = [];
    this.stagesDone = new Set();
    this.renderGrid();
    const s = this.plugin.settings;
    try {
      const res = await findCandidates(fetchJson, this.plugin.subject(this.file), {
        lang: s.language, limit: 30, query: manual,
        search: forceSearch ? 'always' : s.searchByDefault ? 'auto' : 'never',
        onProgress: (stage, found) => {
          if (run !== this.run) return;
          this.stagesDone.add(stage);
          this.found = found;
          this.renderGrid();
        },
      });
      if (run !== this.run) return;
      this.found = res.candidates;
      this.notes = res.notes;
      this.searched = res.searched;
      if (res.wikidata) this.wikidata = res.wikidata;
    } catch (err) {
      if (run !== this.run) return;
      console.error('Publico', err);
      this.error = 'Could not reach Wikimedia. Check your connection and try again.';
    }
    this.loading = false;
    this.renderGrid();
  }

  private renderShell(): void {
    const el = this.contentEl;
    el.empty();
    this.setTitle('');
    const top = el.createDiv('publico-top');
    top.createSpan({ text: 'Find image', cls: 'publico-h' });
    this.subjectEl = top.createSpan({ text: this.subjectLine(), cls: 'publico-subject' });

    const q = el.createDiv('publico-q');
    const input = q.createEl('input', { type: 'text', cls: 'publico-query', attr: { placeholder: 'Search Commons', 'aria-label': 'Search Commons' } });
    input.value = this.query;
    q.createEl('kbd', { text: 'Enter' });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { this.query = input.value.trim(); void this.search(this.query || undefined); }
    });
    window.setTimeout(() => input.focus(), 0);

    this.licEl = el.createDiv('publico-lic');
    this.renderLicences();
    this.gridEl = el.createDiv('publico-grid');
    this.footEl = el.createDiv('publico-foot');
  }

  private renderLicences(): void {
    const el = this.licEl;
    el.empty();
    el.createSpan({ text: 'Licences', cls: 'publico-lic-label' });
    for (const lc of FILTERS) {
      const on = this.filters.has(lc);
      const b = el.createEl('button', { text: FILTER_LABELS[lc] ?? LICENCE_LABELS[lc], cls: 'publico-toggle' });
      b.toggleClass('is-on', on);
      b.setAttr('aria-pressed', String(on));
      b.addEventListener('click', () => {
        if (this.filters.has(lc)) this.filters.delete(lc); else this.filters.add(lc);
        this.plugin.settings.licences = FILTERS.filter((x) => this.filters.has(x));
        void this.plugin.saveSettings();
        this.renderLicences();
        this.renderGrid();
      });
    }
  }

  private renderGrid(): void {
    if (!this.gridEl) return;
    const grid = this.gridEl;
    grid.empty();
    this.subjectEl?.setText(this.subjectLine());
    const kind = this.plugin.subject(this.file).kind;
    const { kept, dropped } = rank(this.found, kind);
    const list = kept.filter((c) => admits([...this.filters], c.licenceClass));
    const hidden = kept.length - list.length;

    if (this.error) grid.createDiv({ cls: 'publico-empty', text: this.error });
    else if (!this.loading && list.length === 0) grid.createDiv({ cls: 'publico-empty', text: hidden ? 'Every match is hidden by the licence filter.' : 'Nothing found. Try a search.' });

    list.forEach((c, i) => this.tile(grid, c, i === 0));
    if (this.loading) {
      const n = Math.max(0, SKELETONS - list.length) || 3;
      for (let i = 0; i < n; i++) {
        const sk = grid.createDiv('publico-cell is-skeleton');
        if (list.length === 0 && i === 0) sk.addClass('is-best');
        sk.createDiv('publico-img');
        sk.createDiv('publico-line');
        sk.createDiv('publico-line is-short');
      }
    }
    this.renderFoot(list.length, hidden, dropped);
  }

  private tile(grid: HTMLElement, c: Candidate, best: boolean): void {
    const cell = grid.createEl('button', { cls: 'publico-cell' });
    if (best) cell.addClass('is-best');
    cell.setAttr('aria-label', `${c.title}, ${c.licence}, ${SOURCE[c.matchedBy]}`);
    const box = cell.createDiv('publico-img');
    const img = box.createEl('img', { attr: { src: c.thumbUrl, alt: '', loading: 'lazy' } });
    img.draggable = false;
    img.addEventListener('load', () => box.addClass('is-loaded'));
    if (c.width < this.plugin.settings.minWidth) cell.addClass('is-small');
    cell.createDiv({ cls: 'publico-title', text: c.title });
    const meta = cell.createDiv('publico-meta');
    const restricted = c.licenceClass === 'restricted' || c.licenceClass === 'nc' || c.licenceClass === 'unknown';
    meta.createSpan({ text: c.licence, cls: restricted ? 'publico-warn' : '' });
    meta.createSpan({ text: ` · ${SOURCE[c.matchedBy]}` });
    if (best && c.width) meta.createSpan({ text: ` · ${c.width.toLocaleString()} × ${c.height.toLocaleString()}` });
    cell.addEventListener('click', () => this.renderReview(c));
  }

  private renderFoot(shown: number, hidden: number, dropped: number): void {
    const f = this.footEl;
    f.empty();
    const status = f.createDiv('publico-status');
    if (this.loading) {
      STAGES.forEach((s, i) => {
        if (i) status.createSpan({ text: ' · ' });
        status.createSpan({ text: s.label, cls: this.stagesDone.has(s.stage) ? 'is-done' : '' });
      });
    } else if (!this.error) {
      const parts = [`${shown} ${shown === 1 ? 'image' : 'images'}, best match first`];
      if (hidden) parts.push(`${hidden} hidden by licence`);
      if (dropped) parts.push(`${dropped} left out as screenshots, logos or too small`);
      status.createSpan({ text: parts.join(' · ') });
      if (!this.filters.has('nc')) for (const n of this.notes) status.createDiv({ text: n, cls: 'publico-note' });
    }
    if (!this.loading && !this.searched) {
      const a = f.createEl('button', { text: 'Search Commons by name', cls: 'publico-link' });
      a.addEventListener('click', () => void this.search(this.query || undefined, true));
    }
  }

  private renderReview(c: Candidate): void {
    const el = this.contentEl;
    el.empty();
    // Set as cover is the user's explicit choice of a new image, so every image field follows it.
    const replace = new Set<Role>(['cover']);
    let specimen = this.plugin.settings.specimenBlock;

    const top = el.createDiv('publico-top');
    top.createSpan({ text: c.title, cls: 'publico-h' });
    const back = top.createEl('button', { text: 'Back to results', cls: 'publico-link' });
    back.addEventListener('click', () => { this.renderShell(); this.renderGrid(); });

    const split = el.createDiv('publico-review');
    split.createDiv('publico-img is-loaded').createEl('img', { attr: { src: c.thumbUrl, alt: c.description || c.title } });
    const side = split.createDiv('publico-side');
    const dl = side.createEl('dl', { cls: 'publico-record' });
    const row = (k: string, v: string, warn = false) => { if (!v) return; dl.createEl('dt', { text: k }); dl.createEl('dd', { text: v, cls: warn ? 'publico-warn' : '' }); };
    row('Title', c.title);
    row('Creator', [c.creator, c.date].filter(Boolean).join(', '));
    row('Licence', c.licence + (c.attributionRequired ? ', attribution required' : ''), c.licenceClass === 'restricted' || c.licenceClass === 'nc');
    row('Source', c.institution || (c.provider === 'wikipedia' ? 'Wikipedia file page' : 'Wikimedia Commons'));
    row('Size', c.width ? `${c.width.toLocaleString()} × ${c.height.toLocaleString()}` : '');
    if (c.sourcePage) {
      dl.createEl('dt', { text: '' });
      dl.createEl('dd').createEl('a', { text: 'Open file page', href: c.sourcePage });
    }

    const changes = side.createDiv('publico-changes');
    const draw = () => {
      changes.empty();
      for (const ch of this.plugin.plan(this.file, c, '…', { replace, wikidata: this.wikidata })) {
        const line = changes.createDiv({ cls: ch.action === 'keep' ? 'is-keep' : '' });
        line.createSpan({ text: ch.property });
        const value = ch.role === 'cover' ? `new file in ${this.plugin.settings.assetFolder || 'attachments'}` : ch.action === 'keep' ? 'kept' : ch.proposed;
        line.createSpan({ text: value });
      }
    };
    draw();

    const opt = side.createEl('label', { cls: 'publico-opt' });
    const box = opt.createEl('input', { type: 'checkbox' });
    box.checked = specimen;
    box.addEventListener('change', () => { specimen = box.checked; });
    const where = this.plugin.settings.specimenPosition === 'top' ? 'under the properties' : 'at the end';
    opt.createSpan({ text: `Show in note ${where}, tagged ^specimen` });

    const act = side.createDiv('publico-act');
    const quiet = act.createDiv();
    const go = async (mode: CommitMode) => {
      this.close();
      try {
        await this.plugin.commit(this.file, c, { mode, replace, specimen: mode === 'cover' && specimen, wikidata: this.wikidata, editor: this.editor });
      } catch (err) {
        console.error('Publico', err);
        new Notice('Publico could not save the image.');
      }
    };
    quiet.createEl('button', { text: 'Download only', cls: 'publico-link' }).addEventListener('click', () => void go('download'));
    if (this.editor) quiet.createEl('button', { text: 'Insert at cursor', cls: 'publico-link' }).addEventListener('click', () => void go('inline'));
    act.createEl('button', { text: 'Set as cover', cls: 'publico-primary' }).addEventListener('click', () => void go('cover'));
  }
}
