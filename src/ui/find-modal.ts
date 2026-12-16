import { Modal, Notice, type App, type Editor, type TFile } from 'obsidian';
import { fetchJson } from '../acquire.ts';
import { admits } from '../licence.ts';
import type PublicoPlugin from '../main.ts';
import { findAll } from '../providers/find.ts';
import { rank, type SubjectKind } from '../rank.ts';
import type { Candidate, MatchSource, Pager } from '../types.ts';

const SKELETONS = 14;

const SOURCE: Record<MatchSource, string> = {
  wikidata: 'Wikidata',
  wikipedia: 'Wikipedia',
  depicts: 'Commons, shows subject',
  creator: 'Commons, made by subject',
  category: 'Commons category',
  search: 'Commons search',
  'museum-id': 'Museum record',
  museum: 'Museum search',
  archive: 'Archive search',
  openverse: 'Openverse',
};

function isRestricted(c: Candidate): boolean {
  return c.licenceClass === 'restricted' || c.licenceClass === 'nc' || c.licenceClass === 'nd' || c.licenceClass === 'unknown' || c.licenceClass === 'other';
}

/**
 * A contact sheet. The search runs on the note's name; the best guess is shown large; Enter sets the
 * selected image and closes, with Undo. Space peeks at an image's record. Licence scope and what gets
 * written are settings, not controls in this window.
 */
export class FindModal extends Modal {
  private found: Candidate[] = [];
  /** Pages loaded by scrolling. Each is ranked on its own and appended, so nothing already on screen moves. */
  private extra: Candidate[] = [];
  private more: Pager[] = [];
  private kind: SubjectKind = 'other';
  /** Move the keys to the grid when the first results land, unless the user is typing. */
  private gridFirst = true;
  /** Images whose file would not load. They leave the grid. */
  private broken = new Set<string>();
  private failed = new Set<string>();
  private tailEl: HTMLElement | null = null;
  private repaint = 0;
  private loadingMore = false;
  private list: Candidate[] = [];
  private wikidata = '';
  private loading = false;
  private error = '';
  private selected = 0;
  private run = 0;
  private peeking = false;
  private input!: HTMLInputElement;
  private gridEl!: HTMLElement;
  private peekEl!: HTMLElement;
  private footEl!: HTMLElement;

  constructor(app: App, private plugin: PublicoPlugin, private file: TFile, private editor?: Editor) {
    super(app);
    this.modalEl.addClass('publico-modal');
    const key = (k: string, fn: () => void) => this.scope.register([], k, () => {
      if (document.activeElement === this.input) return true;
      fn();
      return false;
    });
    key('ArrowRight', () => this.moveBy(1));
    key('ArrowLeft', () => this.moveBy(-1));
    key('ArrowDown', () => this.moveRow(1));
    key('ArrowUp', () => this.moveRow(-1));
    key('Enter', () => this.choose());
    this.scope.register(['Alt'], 'Enter', () => { if (document.activeElement !== this.input) this.choose('inline'); return false; });
    // Quick Look's other key works from anywhere, even while typing.
    this.scope.register(['Mod'], 'y', () => { this.togglePeek(); return false; });
    this.scope.register([], 'Escape', () => {
      if (this.peeking) this.togglePeek();
      else this.close();
      return false;
    });
  }

  onOpen(): void {
    const el = this.contentEl;
    el.empty();
    this.input = el.createEl('input', { type: 'text', cls: 'publico-query', attr: { 'aria-label': 'Search', spellcheck: 'false' } });
    this.input.value = this.plugin.subject(this.file).title;
    this.input.addEventListener('focus', () => this.modalEl.addClass('is-typing'));
    this.input.addEventListener('blur', () => this.modalEl.removeClass('is-typing'));
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (this.input.value.trim()) { this.input.blur(); void this.search(this.input.value.trim()); }
      } else if (e.key === 'ArrowDown' || e.key === 'Tab') {
        e.preventDefault();
        if (this.list.length) this.focusGrid();
      }
    });
    const body = el.createDiv('publico-body');
    this.gridEl = body.createDiv('publico-grid');
    this.gridEl.addEventListener('scroll', () => this.maybeMore(), { passive: true });
    this.gridEl.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); this.togglePeek(); }
    });
    this.peekEl = body.createDiv('publico-peek');
    this.footEl = el.createDiv('publico-foot');
    // The search has already run on the note's name, so the grid takes the keys. Typing jumps to the search field.
    this.modalEl.addEventListener('keydown', (e) => {
      if (document.activeElement === this.input || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.length === 1 && e.key !== ' ') { this.input.value = ''; this.input.focus(); }
      else if (e.key === 'Backspace') { e.preventDefault(); this.input.focus(); }
    }, true);
    void this.search(this.input.value);
  }

  onClose(): void {
    this.run++;
    this.contentEl.empty();
  }

  private async search(text: string): Promise<void> {
    const run = ++this.run;
    this.loading = true;
    this.error = '';
    this.found = [];
    this.kind = this.plugin.subject(this.file).kind;
    this.extra = [];
    this.failed.clear();
    this.more = [];
    this.loadingMore = false;
    this.selected = 0;
    this.gridFirst = true;
    if (this.peeking) this.togglePeek();
    this.render();
    try {
      const s = this.plugin.settings;
      const res = await findAll(fetchJson, this.plugin.subject(this.file), {
        lang: s.language, limit: 30, query: text === this.plugin.subject(this.file).title ? '' : text, search: 'always', museums: true, sources: s.sources, keys: s.keys,
        onProgress: (_stage, found) => { if (run === this.run) { this.found = found; this.render(); } },
      });
      if (run !== this.run) return;
      this.found = res.candidates;
      this.more = res.more;
      this.kind = res.kind;
      for (const f of res.failed) this.failed.add(f);
      if (res.wikidata) this.wikidata = res.wikidata;
    } catch (err) {
      if (run !== this.run) return;
      console.error('Publico', err);
      this.error = 'Could not reach Wikimedia.';
    }
    this.loading = false;
    this.render();
    this.maybeMore();
  }

  private ranked(list: Candidate[]): Candidate[] {
    const allowed = this.plugin.settings.licences;
    return rank(list, this.kind).kept.filter((c) => admits(allowed, c.licenceClass) && !this.broken.has(c.id));
  }

  /** Load the next page from every listing that has more, once the grid is scrolled near its end. */
  private maybeMore(): void {
    const g = this.gridEl;
    if (!g || this.loading || this.loadingMore || this.peeking) return;
    const open = this.more.filter((m) => !m.done);
    if (open.length === 0) return;
    if (g.scrollTop + g.clientHeight < g.scrollHeight - 600) return;
    const run = this.run;
    this.loadingMore = true;
    this.renderTail();
    this.renderFoot();
    void Promise.all(open.map((m) => m.next().catch((err: unknown) => { m.done = true; this.failed.add(m.label); console.warn('Publico:', m.label, err); return [] as Candidate[]; }))).then((pages) => {
      if (run !== this.run) return;
      const fresh = this.ranked(pages.flat());
      const start = this.list.length;
      this.extra.push(...fresh);
      this.list.push(...fresh);
      this.tailEl?.remove();
      this.tailEl = null;
      fresh.forEach((c, n) => this.makeCell(c, start + n));
      this.loadingMore = false;
      this.renderTail();
      this.renderFoot();
      // A short page may leave the grid unscrollable; keep going until it fills or runs out.
      window.setTimeout(() => this.maybeMore(), 0);
    });
  }

  private render(): void {
    const grid = this.gridEl;
    if (!grid) return;
    const keepFocus = grid.contains(document.activeElement);
    grid.empty();
    this.list = [...this.ranked(this.found), ...this.extra.filter((c) => !this.broken.has(c.id))];
    if (this.selected >= this.list.length) this.selected = Math.max(0, this.list.length - 1);
    this.list.forEach((c, i) => this.makeCell(c, i));
    if (this.loading) for (let i = 0; i < Math.max(0, SKELETONS - this.list.length); i++) grid.createDiv('publico-cell is-skeleton');
    if (!this.loading && this.list.length === 0) grid.createDiv({ cls: 'publico-empty', text: this.error || 'Nothing found. Try another name.' });
    this.tailEl = null;
    this.renderTail();
    if (keepFocus || (this.gridFirst && this.list.length && document.activeElement !== this.input)) { this.gridFirst = false; this.focusGrid(); }
    this.renderFoot();
  }

  /** The last row of the grid says what is happening: more loading, more to come, or the end. */
  private renderTail(): void {
    const grid = this.gridEl;
    if (!grid) return;
    this.tailEl?.remove();
    this.tailEl = null;
    if (this.loading || this.list.length === 0) return;
    const tail = grid.createDiv('publico-tail');
    this.tailEl = tail;
    if (this.loadingMore) {
      for (let i = 0; i < 5; i++) tail.createDiv('publico-cell is-skeleton');
      return;
    }
    const left = this.more.filter((m) => !m.done).length;
    const missed = this.failed.size ? ` · no answer from ${[...this.failed].join(', ')}` : '';
    tail.createDiv({ cls: 'publico-end', text: left ? `${this.list.length} images · scroll for more${missed}` : `${this.list.length} images · end of results${missed}` });
  }

  private makeCell(c: Candidate, i: number): void {
    const cell = this.gridEl.createDiv({ cls: 'publico-cell', attr: { role: 'button' } });
    if (i === 0) cell.addClass('is-lead');
    cell.toggleClass('is-selected', i === this.selected);
    cell.setAttr('aria-label', `${c.title}, ${c.licence}`);
    cell.tabIndex = i === this.selected ? 0 : -1;
    const img = cell.createEl('img', { attr: { src: c.thumbUrl, alt: '', loading: 'lazy' } });
    img.draggable = false;
    img.addEventListener('load', () => cell.addClass('is-loaded'));
    img.addEventListener('error', () => {
      this.broken.add(c.id);
      cell.addClass('is-broken');
      // Gather failures, then rebuild once.
      window.clearTimeout(this.repaint);
      this.repaint = window.setTimeout(() => this.render(), 400);
    });
    if (isRestricted(c)) cell.createSpan({ cls: 'publico-mark', attr: { title: c.licence } });
    cell.addEventListener('mouseenter', () => this.select(i, false));
    cell.addEventListener('click', (e) => {
      this.select(i, false);
      if (e.metaKey || e.ctrlKey || e.altKey) { if (!this.peeking) this.togglePeek(); }
      else this.choose();
    });
  }

  private cells(): HTMLElement[] {
    return Array.from(this.gridEl.querySelectorAll<HTMLElement>('.publico-cell:not(.is-skeleton)'));
  }

  private select(i: number, scroll = true): void {
    if (i < 0 || i >= this.list.length) return;
    this.selected = i;
    this.cells().forEach((el, n) => { el.toggleClass('is-selected', n === i); el.tabIndex = n === i ? 0 : -1; });
    const cell = this.cells()[i];
    if (scroll) { cell?.focus({ preventScroll: true }); cell?.scrollIntoView({ block: 'nearest' }); }
    if (this.peeking) this.renderPeek();
    this.renderFoot();
  }

  private focusGrid(): void {
    this.select(this.selected);
  }

  private moveBy(d: number): void {
    this.select(Math.max(0, Math.min(this.list.length - 1, this.selected + d)));
  }

  /** Up and down follow the layout, so the large first image behaves like two rows. */
  private moveRow(dir: 1 | -1): void {
    const cells = this.cells();
    const cur = cells[this.selected]?.getBoundingClientRect();
    if (!cur) return;
    const cx = cur.left + cur.width / 2;
    let best = -1;
    let bestScore = Infinity;
    cells.forEach((el, i) => {
      if (i === this.selected) return;
      const r = el.getBoundingClientRect();
      const ahead = dir > 0 ? r.top >= cur.bottom - 1 : r.bottom <= cur.top + 1;
      if (!ahead) return;
      const dy = dir > 0 ? r.top - cur.bottom : cur.top - r.bottom;
      const dx = Math.abs(r.left + r.width / 2 - cx);
      const s = dy * 10 + dx;
      if (s < bestScore) { bestScore = s; best = i; }
    });
    if (best >= 0) this.select(best);
    else if (dir < 0) this.input.focus();
  }

  private togglePeek(): void {
    if (!this.list[this.selected] && !this.peeking) return;
    this.peeking = !this.peeking;
    this.modalEl.toggleClass('is-peeking', this.peeking);
    if (this.peeking) this.renderPeek();
    else this.peekEl.empty();
    this.renderFoot();
  }

  private renderPeek(): void {
    const c = this.list[this.selected];
    const p = this.peekEl;
    p.empty();
    if (!c) return;
    const pic = p.createDiv('publico-peek-img');
    const img = pic.createEl('img', { attr: { src: c.thumbUrl, alt: '' } });
    img.addEventListener('error', () => img.remove());
    const dl = p.createEl('dl', { cls: 'publico-record' });
    const row = (k: string, v: string, cls = '') => { if (!v) return; dl.createEl('dt', { text: k }); dl.createEl('dd', { text: v, cls }); };
    row('Title', c.title);
    row('Creator', c.creator);
    row('Date', c.date);
    row('Licence', c.licence, isRestricted(c) ? 'publico-warn' : '');
    row('Size', c.width ? `${c.width} × ${c.height}` : '');
    dl.createEl('dt', { text: 'Source' });
    const src = dl.createEl('dd');
    const where = c.provider === 'commons' || c.provider === 'wikipedia' ? SOURCE[c.matchedBy] : c.provider;
    if (c.sourcePage) src.createEl('a', { text: where, href: c.sourcePage });
    else src.setText(where);
  }

  private renderFoot(): void {
    const f = this.footEl;
    if (!f) return;
    f.empty();
    const c = this.list[this.selected];
    const left = f.createDiv('publico-foot-left');
    if (this.loading && !c) left.setText('Searching…');
    else if (this.loadingMore) left.setText('Loading more…');
    else if (c) left.setText(c.title);
    else left.setText('');
    const right = f.createDiv('publico-foot-right');
    const inline = this.plugin.settings.specimenBlock;
    right.createSpan({ text: inline ? '↵ set as cover and inline' : '↵ set as cover' });
    right.createSpan({ text: '⌥↵ insert' });
    right.createSpan({ text: this.peeking ? 'space hide' : 'space or ⌘-click peek' });
    right.createSpan({ text: 'type to search' });
    right.createSpan({ text: 'esc' });
  }

  /** cover: set as the note's cover. inline: put the picture in the body at the cursor and leave the cover alone. */
  private choose(mode: 'cover' | 'inline' = 'cover'): void {
    const c = this.list[this.selected];
    if (!c) return;
    this.close();
    void this.plugin
      .commit(this.file, c, { mode, replace: new Set(['cover']), specimen: this.plugin.settings.specimenBlock, wikidata: this.wikidata, editor: this.editor })
      .catch((err) => {
        console.error('Publico', err);
        new Notice('Publico could not save the image.');
      });
  }
}
