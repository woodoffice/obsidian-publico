import type { LicenceClass } from './types.ts';

/** Short, stable forms written to notes. */
export function shortLicence(raw: string): string {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return 'unverified';
  if (/fair use|non-free|nonfree|all rights reserved|copyrighted/i.test(text)) return 'Non-free';
  if (/^cc0|creative commons zero|cc-zero/i.test(text)) return 'CC0 1.0';
  if (/public domain|^pd\b|^pd-|no known copyright|no restrictions/i.test(text)) return 'Public domain';
  const cc = text.match(/^cc[ -]?(by(?:[ -](?:sa|nc|nd))*)(?:[ -]([0-9.]+))?/i);
  if (cc) {
    const parts = cc[1].toUpperCase().replace(/[ ]/g, '-');
    return `CC ${parts}${cc[2] ? ` ${cc[2]}` : ''}`;
  }
  return text;
}

export function licenceClass(raw: string): LicenceClass {
  const s = shortLicence(raw);
  if (s === 'unverified') return 'unknown';
  if (s === 'CC0 1.0') return 'cc0';
  if (s === 'Public domain') return 'pd';
  if (s === 'Non-free') return 'restricted';
  if (/^CC BY/.test(s)) {
    if (/NC/.test(s)) return 'nc';
    if (/ND/.test(s)) return 'nd';
    if (/SA/.test(s)) return 'by-sa';
    return 'by';
  }
  return 'other';
}

export const LICENCE_LABELS: Record<LicenceClass, string> = {
  pd: 'Public domain',
  cc0: 'CC0',
  by: 'CC BY',
  'by-sa': 'CC BY-SA',
  nc: 'Non-commercial',
  nd: 'No derivatives',
  restricted: 'Non-free',
  other: 'Other',
  unknown: 'Unknown',
};

/** The non-commercial setting also admits restricted images (fair use, unknown terms): fine for private study, never for publication. */
export function admits(selected: readonly LicenceClass[], cls: LicenceClass): boolean {
  if (selected.includes(cls)) return true;
  return selected.includes('nc') && (cls === 'restricted' || cls === 'other' || cls === 'unknown');
}
