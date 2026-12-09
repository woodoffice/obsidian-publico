import { requestUrl, TFile, type App } from 'obsidian';
import { assetName, extensionFor, joinPath, shortHash } from './naming.ts';
import type { Candidate, Fetcher } from './types.ts';

export const USER_AGENT = 'Publico/0.1 (Obsidian plugin by WOOD OFFICE; https://github.com/woodoffice/obsidian-publico)';

export const fetchJson: Fetcher = async (url) => {
  const res = await requestUrl({ url, headers: { 'Api-User-Agent': USER_AGENT } });
  return res.json as unknown;
};

export interface Acquired { path: string; created: boolean }

/** Find an image already in the vault for this source, via any note that records it. */
export function existingAssetFor(app: App, sourceProperty: string, coverProperty: string, source: string): string | null {
  if (!source) return null;
  for (const file of app.vault.getMarkdownFiles()) {
    const fm = app.metadataCache.getFileCache(file)?.frontmatter;
    if (!fm || fm[sourceProperty] !== source) continue;
    const cover: unknown = fm[coverProperty];
    const m = typeof cover === 'string' ? cover.match(/\[\[([^\]|#]+)/) : null;
    const target = m ? app.metadataCache.getFirstLinkpathDest(m[1], file.path) : null;
    if (target) return target.path;
  }
  return null;
}

async function ensureFolder(app: App, folder: string): Promise<void> {
  if (!folder || app.vault.getAbstractFileByPath(folder)) return;
  await app.vault.createFolder(folder);
}

/** Download the original, name it slug-hash.ext and reuse an identical file if one exists. */
export async function acquire(app: App, c: Candidate, folder: string, notePath: string): Promise<Acquired> {
  const res = await requestUrl({ url: c.originalUrl, headers: { 'Api-User-Agent': USER_AGENT } });
  const data = res.arrayBuffer;
  const hash = await shortHash(data);
  const ext = extensionFor(c.mime, c.originalUrl);
  const suffix = `-${hash}.${ext}`;
  const twin = app.vault.getFiles().find((f) => f.name.endsWith(suffix));
  if (twin) return { path: twin.path, created: false };
  let target: string;
  if (folder) {
    await ensureFolder(app, folder);
    target = joinPath(folder, assetName(c.title, hash, ext));
  } else {
    target = await app.fileManager.getAvailablePathForAttachment(assetName(c.title, hash, ext), notePath);
  }
  const file = await app.vault.createBinary(target, data);
  return { path: file.path, created: true };
}

export async function trashIfUnused(app: App, path: string): Promise<void> {
  const file = app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) return;
  const used = Object.values(app.metadataCache.resolvedLinks).some((links) => links[path]);
  if (!used) await app.fileManager.trashFile(file);
}
