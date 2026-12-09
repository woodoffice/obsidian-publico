import { MarkdownView, Notice, Plugin, TFile, type Editor } from 'obsidian';
import { acquire, existingAssetFor, fetchJson, trashIfUnused } from './acquire.ts';
import { findAll } from './providers/find.ts';
import { rank } from './rank.ts';
import { applyChanges, creditLine, placeSpecimen, planChanges, proposedValues, restore, type Change, type Role } from './record.ts';
import { allowed, DEFAULT_SETTINGS, normalizeSettings, type PublicoSettings } from './settings.ts';
import { PublicoSettingTab } from './settings-tab.ts';
import { subjectFrom } from './subject.ts';
import type { Candidate } from './types.ts';
import { FindModal } from './ui/find-modal.ts';

export type CommitMode = 'cover' | 'inline' | 'download';

export interface CommitOptions {
  mode: CommitMode;
  replace: ReadonlySet<Role>;
  specimen: boolean;
  wikidata: string;
  editor?: Editor;
}

interface UndoRecord { file: TFile; previous: Record<string, unknown>; bodyBefore: string; bodyAfter: string; asset: string; created: boolean }

export default class PublicoPlugin extends Plugin {
  settings: PublicoSettings = DEFAULT_SETTINGS;

  async onload(): Promise<void> {
    this.settings = normalizeSettings(await this.loadData());
    this.addCommand({ id: 'quick-grab', name: 'Quick grab image for this note', checkCallback: (checking) => this.withNote(checking, (f) => void this.quickGrab(f)) });
    this.addCommand({ id: 'find', name: 'Find image for this note', checkCallback: (checking) => this.withNote(checking, (f) => this.openFind(f)) });
    this.addSettingTab(new PublicoSettingTab(this.app, this));
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private withNote(checking: boolean, run: (file: TFile) => void): boolean {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== 'md') return false;
    if (!checking) run(file);
    return true;
  }

  private frontmatter(file: TFile): Record<string, unknown> | undefined {
    return this.app.metadataCache.getFileCache(file)?.frontmatter;
  }

  subject(file: TFile) {
    return subjectFrom(file.basename, this.frontmatter(file), this.settings.mapping.wikidata.property);
  }

  editorFor(file: TFile): Editor | undefined {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    return view?.file?.path === file.path ? view.editor : undefined;
  }

  openFind(file: TFile): void {
    new FindModal(this.app, this, file, this.editorFor(file)).open();
  }

  /** Fast path: take the strongest open-licence match from the note's own Wikidata or Wikipedia link. Never searches, never replaces. */
  async quickGrab(file: TFile): Promise<void> {
    const cover = this.settings.mapping.cover;
    if (cover.enabled && this.frontmatter(file)?.[cover.property]) {
      new Notice('This note already has a cover. Run find image to choose another.');
      return;
    }
    const notice = new Notice('Looking for an image…', 0);
    try {
      const subject = this.subject(file);
      const { candidates, wikidata, kind } = await findAll(fetchJson, subject, { lang: this.settings.language, limit: 0, search: 'never', deep: false, museums: false, sources: this.settings.sources, keys: this.settings.keys });
      const best = rank(candidates, kind).kept.find((c) => allowed(this.settings, c.licenceClass, c.width));
      notice.hide();
      if (!best) {
        new Notice('No confident match. Opening find image.');
        this.openFind(file);
        return;
      }
      await this.commit(file, best, { mode: 'cover', replace: new Set(), specimen: this.settings.specimenBlock, wikidata });
    } catch (err) {
      notice.hide();
      console.error('Publico', err);
      new Notice('Publico could not reach Wikimedia. Check your connection and try again.');
    }
  }

  plan(file: TFile, c: Candidate, assetPath: string | null, opts: Pick<CommitOptions, 'replace' | 'wikidata'>): Change[] {
    const values = proposedValues({ ...c, wikidata: this.settings.fillWikidata ? (c.wikidata || opts.wikidata) : '' }, assetPath, this.settings.notClearedValue);
    return planChanges(this.frontmatter(file), this.settings.mapping, values, opts.replace);
  }

  async commit(file: TFile, c: Candidate, opts: CommitOptions): Promise<void> {
    const cover = this.settings.mapping.cover;
    if (opts.mode === 'cover' && !opts.replace.has('cover') && cover.enabled && this.frontmatter(file)?.[cover.property]) {
      new Notice('This note already has a cover. Nothing was changed.');
      return;
    }
    const reused = existingAssetFor(this.app, this.settings.mapping.imageSource.property, this.settings.mapping.cover.property, c.sourcePage);
    const asset = reused ? { path: reused, created: false } : await acquire(this.app, c, this.settings.assetFolder, file.path);
    const undo: UndoRecord = { file, previous: {}, bodyBefore: '', bodyAfter: '', asset: asset.path, created: asset.created };

    if (opts.mode === 'cover') {
      const coverProp = this.settings.mapping.cover.property;
      const coverValue: unknown = this.frontmatter(file)?.[coverProp];
      const oldCover = typeof coverValue === 'string' ? coverValue : '';
      const changes = this.plan(file, c, asset.path, opts);
      await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => { undo.previous = applyChanges(fm, changes); });
      if (opts.specimen) {
        await this.app.vault.process(file, (text) => {
          const next = placeSpecimen(text, asset.path, oldCover, c, { position: this.settings.specimenPosition, caption: this.settings.specimenCaption, notCleared: this.settings.notClearedValue });
          if (next !== text) { undo.bodyBefore = text; undo.bodyAfter = next; }
          return next;
        });
      }
    } else if (opts.mode === 'inline') {
      // An extra picture in the body, with its credit, at the cursor (or at the end without an editor). The cover stays.
      const credit = creditLine(c) || c.title;
      const block = `![[${asset.path}]]\n*${credit}. ${c.licence}.*${c.sourcePage ? ` [Source](${c.sourcePage})` : ''}\n`;
      if (opts.editor) {
        undo.bodyBefore = opts.editor.getValue();
        const at = opts.editor.getCursor();
        const lead = opts.editor.getLine(at.line).trim() ? '\n\n' : '';
        opts.editor.replaceSelection(`${lead}${block}\n`);
        undo.bodyAfter = opts.editor.getValue();
      } else {
        await this.app.vault.process(file, (text) => {
          const next = `${text.replace(/\s*$/, '')}\n\n${block}`;
          undo.bodyBefore = text; undo.bodyAfter = next;
          return next;
        });
      }
    }

    const label = opts.mode === 'download' ? `Saved ${asset.path}` : opts.mode === 'inline' ? `Inserted ${c.title}` : `Added ${c.title}${reused ? ' (reused existing file)' : ''}`;
    const frag = createFragment((f) => {
      f.createSpan({ text: `${label}. ` });
      if (opts.mode !== 'download') {
        const btn = f.createEl('button', { text: 'Undo', cls: 'publico-undo' });
        btn.addEventListener('click', () => void this.undo(undo));
      }
    });
    new Notice(frag, 8000);
  }

  private async undo(u: UndoRecord): Promise<void> {
    const editor = this.editorFor(u.file);
    if (u.bodyAfter && editor && editor.getValue() === u.bodyAfter) editor.setValue(u.bodyBefore);
    else if (u.bodyAfter) await this.app.vault.process(u.file, (text) => text === u.bodyAfter ? u.bodyBefore : text);
    await this.app.fileManager.processFrontMatter(u.file, (fm: Record<string, unknown>) => restore(fm, u.previous));
    if (u.created) window.setTimeout(() => void trashIfUnused(this.app, u.asset), 500);
    new Notice('Undone.');
  }
}
