import { requestUrl, TFile, TFolder, type App } from 'obsidian';
import { assetName, extensionFor, joinPath, shortHash } from './naming.ts';
import type { Candidate, Fetcher } from './types.ts';

export const USER_AGENT = 'Publico/0.1 (Obsidian plugin by WOOD OFFICE; https://github.com/woodoffice/obsidian-publico)';

export const fetchJson: Fetcher = async (url) => {
  const res = await requestUrl({ url, headers: { 'Api-User-Agent': USER_AGENT } });
  return res.json as unknown;
};

export interface Acquired { path: string; created: boolean }

async function ensureFolder(app: App, folder: string): Promise<void> {
  if (!folder || app.vault.getAbstractFileByPath(folder)) return;
  await app.vault.createFolder(folder);
}

/** An identical file already in the folder the image would go to. Looks in that one folder only, never the whole vault. */
function twinIn(app: App, folderPath: string, suffix: string): TFile | null {
  const folder = folderPath ? app.vault.getAbstractFileByPath(folderPath) : app.vault.getRoot();
  if (!(folder instanceof TFolder)) return null;
  return folder.children.find((f): f is TFile => f instanceof TFile && f.name.endsWith(suffix)) ?? null;
}

/** Download the original, name it slug-hash.ext and reuse an identical file in the same folder if one exists. */
export async function acquire(app: App, c: Candidate, folder: string, notePath: string): Promise<Acquired> {
  const res = await requestUrl({ url: c.originalUrl, headers: { 'Api-User-Agent': USER_AGENT } });
  const data = res.arrayBuffer;
  const hash = await shortHash(data);
  const ext = extensionFor(c.mime, c.originalUrl);
  const suffix = `-${hash}.${ext}`;
  let target: string;
  if (folder) {
    target = joinPath(folder, assetName(c.title, hash, ext));
  } else {
    target = await app.fileManager.getAvailablePathForAttachment(assetName(c.title, hash, ext), notePath);
  }
  const dir = target.includes('/') ? target.slice(0, target.lastIndexOf('/')) : '';
  const twin = twinIn(app, dir, suffix);
  if (twin) return { path: twin.path, created: false };
  if (folder) await ensureFolder(app, folder);
  const file = await app.vault.createBinary(target, data);
  return { path: file.path, created: true };
}

export async function trashIfUnused(app: App, path: string): Promise<void> {
  const file = app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) return;
  const used = Object.values(app.metadataCache.resolvedLinks).some((links) => links[path]);
  if (!used) await app.fileManager.trashFile(file);
}
