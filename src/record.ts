import type { Candidate } from './types.ts';

/** The provenance fields Publico can write, keyed by role. Users map each role to a property name. */
export type Role = 'cover' | 'imageStatus' | 'imageSource' | 'imageLicense' | 'credit' | 'artworkRights' | 'commercialUse' | 'wikidata';

export const ROLES: Role[] = ['cover', 'imageStatus', 'imageSource', 'imageLicense', 'credit', 'artworkRights', 'commercialUse', 'wikidata'];

export interface FieldMap { property: string; enabled: boolean }
export type Mapping = Record<Role, FieldMap>;

export interface Change {
  role: Role;
  property: string;
  current: unknown;
  proposed: string;
  /** add: field is empty; keep: field is filled and stays; replace: filled and the user chose to replace. */
  action: 'add' | 'keep' | 'replace';
}

export function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0 || value.every(isEmpty);
  return false;
}

export function creditLine(c: Candidate): string {
  if (c.credit) return c.credit;
  return [c.creator, c.title, c.date, c.institution].filter((p) => p && p.trim()).join(', ');
}

/** The values Publico would write for a candidate, before looking at the note. */
export function proposedValues(c: Candidate, assetPath: string | null, notCleared: string): Partial<Record<Role, string>> {
  const values: Partial<Record<Role, string>> = {
    imageSource: c.sourcePage || c.originalUrl,
    imageLicense: c.licence,
    credit: creditLine(c),
    commercialUse: notCleared,
  };
  if (assetPath) {
    values.cover = `[[${assetPath}]]`;
    values.imageStatus = 'local';
  }
  if (c.artworkRights) values.artworkRights = c.artworkRights;
  if (c.wikidata) values.wikidata = c.wikidata;
  return values;
}

/** Fields that describe the image file. They travel together: a new cover replaces all of them. */
export const IMAGE_ROLES: Role[] = ['cover', 'imageStatus', 'imageSource', 'imageLicense', 'credit', 'commercialUse'];

/**
 * Plan the frontmatter changes. Filled fields are kept unless their role is in `replace`.
 * Replacing the cover replaces every image field with it, so provenance never describes the old file.
 * Commercial use is only ever reset to not-cleared alongside a new cover, never on its own.
 */
export function planChanges(
  frontmatter: Record<string, unknown> | undefined,
  mapping: Mapping,
  values: Partial<Record<Role, string>>,
  replace: ReadonlySet<Role> = new Set(),
): Change[] {
  const fm = frontmatter ?? {};
  const changes: Change[] = [];
  const newCover = replace.has('cover');
  for (const role of ROLES) {
    const field = mapping[role];
    const proposed = values[role];
    if (!field?.enabled || !field.property || proposed === undefined || proposed === '') continue;
    const current = fm[field.property];
    let action: Change['action'] = isEmpty(current) ? 'add' : 'keep';
    const replaceable = role === 'commercialUse' ? newCover : replace.has(role) || (newCover && IMAGE_ROLES.includes(role));
    if (action === 'keep' && replaceable) action = 'replace';
    if (action === 'keep' && String(current) === proposed) continue;
    changes.push({ role, property: field.property, current, proposed, action });
  }
  return changes;
}

/** Apply planned changes to a frontmatter object in place. Returns the previous values for undo. */
export function applyChanges(fm: Record<string, unknown>, changes: Change[]): Record<string, unknown> {
  const previous: Record<string, unknown> = {};
  for (const ch of changes) {
    if (ch.action === 'keep') continue;
    previous[ch.property] = Object.prototype.hasOwnProperty.call(fm, ch.property) ? fm[ch.property] : undefined;
    fm[ch.property] = ch.proposed;
  }
  return previous;
}

export function restore(fm: Record<string, unknown>, previous: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete fm[key];
    else fm[key] = value;
  }
}

/** The ^specimen block appended to a note on request. One caption, one place. */
export function specimenBlock(assetPath: string, c: Candidate, notClearedLabel: string): string {
  const credit = creditLine(c);
  const source = c.sourcePage ? ` [Source](${c.sourcePage}).` : '';
  return [
    `![[${assetPath}]]`,
    '',
    '^specimen',
    '',
    `*${credit || 'Credit unknown'}.*${source} **Image licence:** ${c.licence}. **Commercial use:** ${notClearedLabel}.`,
  ].join('\n');
}
