import { Modal, Notice, Setting, type App, type Editor, type TFile } from 'obsidian';
import { fetchJson } from '../acquire.ts';
import { admits, LICENCE_LABELS } from '../licence.ts';
import type PublicoPlugin from '../main.ts';
import type { CommitMode } from '../main.ts';
import { findCandidates } from '../providers/wikimedia.ts';
import type { Role } from '../record.ts';
import type { Candidate, LicenceClass, MatchSource } from '../types.ts';

const FILTERS: LicenceClass[] = ['pd', 'cc0', 'by', 'by-sa', 'nc', 'nd'];

const SECTIONS: Record<MatchSource, string> = {
  wikidata: 'Wikidata image',
  wikipedia: 'Wikipedia lead image',
  depicts: 'Shows this subject',
  creator: 'Made by this subject',
  category: 'Commons category',
  search: 'Search results',
};

export class FindModal extends Modal {
  private candidates: Candidate[] = [];
  private wikidata = '';
  private filters: Set<LicenceClass>;
  private query = '';
  private status = '';
  private notes: string[] = [];
  private searched = false;

  constructor(app: App, private plugin: PublicoPlugin, private file: TFile, private editor?: Editor) {
    super(app);
    this.filters = new Set(plugin.settings.licences);
    this.modalEl.addClass('publico-modal');
  }

  onOpen(): void {
    this.setTitle('Find image');
    void this.search();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private visible(): Candidate[] {
    return this.candidates.filter((c) => admits([...this.filters], c.licenceClass));
  }

  private async search(manual?: string, forceSearch = false): Promise<void> {
    this.status = 'Searching…';
    this.renderGrid();
    try {
      const s = this.plugin.settings;
      const res = await findCandidates(fetchJson, this.plugin.subject(this.file), { lang: s.language, limit: 30, search: forceSearch ? 'always' : s.searchByDefault ? 'auto' : 'never', query: manual });
      this.candidates = res.candidates;
      this.notes = res.notes;
      this.searched = res.searched;
      if (res.wikidata) this.wikidata = res.wikidata;
      this.status = '';
    } catch (err) {
      console.error('Publico', err);
      this.status = 'Could not reach Wikimedia. Check your connection and try again.';
    }
    this.renderGrid();
  }

  private renderGrid(): void {
    const el = this.contentEl;
    el.empty();
    const subject = this.plugin.subject(this.file);
    const bar = el.createDiv('publico-bar');
    const input = bar.createEl('input', { type: 'search', cls: 'publico-query' });
    input.placeholder = [subject.title, ...subject.makers.slice(0, 1)].join(' · ');
    input.value = this.query;
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { this.query = input.value; void this.search(input.value); }
    });
    window.setTimeout(() => input.focus(), 0);

    const chips = el.createDiv('publico-chips');
    for (const lc of FILTERS) {
      const on = this.filters.has(lc);
      const chip = chips.createEl('button', { text: lc === 'nc' ? 'Non-commercial and non-free' : LICENCE_LABELS[lc], cls: 'publico-chip' });
      chip.toggleClass('is-on', on);
      chip.setAttr('aria-pressed', String(on));
      chip.setAttr('aria-label', `${LICENCE_LABELS[lc]}: ${on ? 'shown' : 'hidden'}`);
      chip.addEventListener('click', () => {
        if (this.filters.has(lc)) this.filters.delete(lc); else this.filters.add(lc);
        // The pills are the setting: remember them for next time.
        this.plugin.settings.licences = FILTERS.filter((x) => this.filters.has(x));
        void this.plugin.saveSettings();
        this.renderGrid();
      });
    }

    const list = this.visible();
    const grid = el.createDiv('publico-grid');
    if (this.status) grid.createDiv({ cls: 'publico-empty', text: this.status });
    else if (list.length === 0) grid.createDiv({ cls: 'publico-empty', text: 'No openly licensed images found. Try another search.' });
    let section: MatchSource | null = null;
    for (const c of list) {
      if (c.matchedBy !== section) {
        section = c.matchedBy;
        const head = grid.createDiv({ cls: 'publico-section' });
        head.createSpan({ text: SECTIONS[section] });
        head.createSpan({ cls: 'publico-count', text: String(list.filter((x) => x.matchedBy === section).length) });
      }
      const tile = grid.createEl('button', { cls: 'publico-tile' });
      tile.setAttr('aria-label', `${c.title}, ${c.licence}`);
      const img = tile.createEl('img', { attr: { src: c.thumbUrl, alt: '', loading: 'lazy' } });
      img.draggable = false;
      const meta = tile.createDiv('publico-tile-meta');
      meta.createSpan({ text: c.title, cls: 'publico-tile-title' });
      meta.createSpan({ text: c.licence, cls: 'publico-tag' });
      if (c.width < this.plugin.settings.minWidth) tile.addClass('is-small');
      if (c.licenceClass === 'restricted' || c.licenceClass === 'nc') tile.addClass('is-restricted');
      tile.addEventListener('click', () => this.renderReview(c));
    }
    const hidden = this.candidates.length - list.length;
    const ft = el.createDiv('publico-footer');
    const info = ft.createDiv('publico-info');
    if (!this.status) info.createDiv({ text: `${list.length} images · ${hidden} hidden by licence filter` });
    for (const n of this.notes) info.createDiv({ text: n, cls: 'publico-note' });
    if (!this.status) info.addClass('has-count');
    if (!this.status && !this.searched) {
      const more = ft.createEl('button', { text: 'Search Commons by name', cls: 'publico-btn' });
      more.addEventListener('click', () => void this.search(this.query || undefined, true));
    }
  }

  private renderReview(c: Candidate): void {
    const el = this.contentEl;
    el.empty();
    this.setTitle('Review image');
    // Set as cover is the user's explicit choice of a new image, so every image field follows it.
    const replace = new Set<Role>(['cover']);
    let specimen = this.plugin.settings.specimenBlock;

    const split = el.createDiv('publico-split');
    split.createEl('img', { cls: 'publico-preview', attr: { src: c.thumbUrl, alt: c.description || c.title } });
    const side = split.createDiv('publico-side');
    const dl = side.createEl('dl', { cls: 'publico-kv' });
    const row = (k: string, v: string) => { if (!v) return; dl.createEl('dt', { text: k }); dl.createEl('dd', { text: v }); };
    row('Title', c.title);
    row('Creator', [c.creator, c.date].filter(Boolean).join(', '));
    row('Licence', c.licence + (c.attributionRequired ? ' · attribution required' : ''));
    row('Source', c.institution || 'Wikimedia Commons');
    row('Size', `${c.width} × ${c.height}${c.bytes ? `, ${(c.bytes / 1e6).toFixed(1)} MB` : ''}`);
    if (c.sourcePage) {
      const a = side.createEl('a', { text: 'Open file page', href: c.sourcePage });
      a.addClass('publico-link');
    }

    const diff = side.createDiv('publico-diff');
    const drawDiff = () => {
      diff.empty();
      for (const ch of this.plugin.plan(this.file, c, '…', { replace, wikidata: this.wikidata })) {
        const line = diff.createDiv({ cls: `publico-diff-${ch.action}` });
        const value = ch.role === 'cover' ? 'local file in ' + (this.plugin.settings.assetFolder || 'attachments') : ch.proposed;
        if (ch.action === 'keep') {
          line.setText(`= ${ch.property}: kept`);
          if (ch.role !== 'commercialUse' && !replace.has('cover')) {
            const b = line.createEl('button', { text: 'Replace', cls: 'publico-mini' });
            b.addEventListener('click', () => { replace.add(ch.role); drawDiff(); });
          }
        } else {
          line.setText(`${ch.action === 'replace' ? '~' : '+'} ${ch.property}: ${value}`);
        }
      }
    };
    drawDiff();

    const where = this.plugin.settings.specimenPosition === 'top' ? 'under the properties' : 'at the end of the note';
    new Setting(el).setName('Show image in the note').setDesc(`Embeds it ${where}, tagged ^specimen. An embed of the old cover is updated instead.`)
      .addToggle((t) => t.setValue(specimen).onChange((v) => { specimen = v; }));

    const ft = el.createDiv('publico-footer');
    const back = ft.createEl('button', { text: 'Back', cls: 'publico-btn' });
    back.addEventListener('click', () => { this.setTitle('Find image'); this.renderGrid(); });
    const actions = ft.createDiv('publico-actions');
    const go = async (mode: CommitMode) => {
      this.close();
      try {
        await this.plugin.commit(this.file, c, { mode, replace, specimen: mode === 'cover' && specimen, wikidata: this.wikidata, editor: this.editor });
      } catch (err) {
        console.error('Publico', err);
        new Notice('Publico could not save the image.');
      }
    };
    actions.createEl('button', { text: 'Download only', cls: 'publico-btn' }).addEventListener('click', () => void go('download'));
    if (this.editor) actions.createEl('button', { text: 'Insert inline', cls: 'publico-btn' }).addEventListener('click', () => void go('inline'));
    actions.createEl('button', { text: 'Set as cover', cls: 'publico-btn is-primary' }).addEventListener('click', () => void go('cover'));
  }
}
