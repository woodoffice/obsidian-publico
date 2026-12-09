import { admits } from './licence.ts';
import { KEYED, SOURCE_IDS, SOURCE_INFO, type KeyedSource, type SourceId } from './providers/museums.ts';
import type { LicenceClass } from './types.ts';
import { ROLES, type Mapping, type Role } from './record.ts';

export type PresetName = 'atlas' | 'generic';

export interface PublicoSettings {
  preset: PresetName;
  mapping: Mapping;
  assetFolder: string;
  licences: LicenceClass[];
  minWidth: number;
  language: string;
  searchByDefault: boolean;
  fillWikidata: boolean;
  specimenBlock: boolean;
  specimenPosition: 'top' | 'end';
  specimenCaption: boolean;
  notClearedValue: string;
  sources: Record<SourceId, boolean>;
  keys: Record<KeyedSource, string>;
}

export const ROLE_LABELS: Record<Role, string> = {
  cover: 'Cover image',
  imageStatus: 'Image status',
  imageSource: 'Image source',
  imageLicense: 'Image licence',
  credit: 'Credit',
  artworkRights: 'Artwork rights',
  commercialUse: 'Commercial use',
  wikidata: 'Wikidata ID',
};

export const PRESETS: Record<PresetName, Mapping> = {
  atlas: {
    cover: { property: 'cover', enabled: true },
    imageStatus: { property: 'image status', enabled: true },
    imageSource: { property: 'image source', enabled: true },
    imageLicense: { property: 'image license', enabled: true },
    credit: { property: 'credit', enabled: true },
    artworkRights: { property: 'artwork rights', enabled: true },
    commercialUse: { property: 'commercial use', enabled: true },
    wikidata: { property: 'wikidata', enabled: true },
  },
  generic: {
    cover: { property: 'cover', enabled: true },
    imageStatus: { property: 'image status', enabled: false },
    imageSource: { property: 'image source', enabled: true },
    imageLicense: { property: 'image license', enabled: true },
    credit: { property: 'credit', enabled: true },
    artworkRights: { property: 'artwork rights', enabled: false },
    commercialUse: { property: 'commercial use', enabled: false },
    wikidata: { property: 'wikidata', enabled: false },
  },
};

export const OPEN_LICENCES: LicenceClass[] = ['pd', 'cc0', 'by', 'by-sa'];
/** Open licences are the default. The Atlas preset also shows non-commercial and non-free images, for private study. */
export const DEFAULT_LICENCES: LicenceClass[] = OPEN_LICENCES;
export const STUDY_LICENCES: LicenceClass[] = ['pd', 'cc0', 'by', 'by-sa', 'nc'];
const ALL_LICENCES: LicenceClass[] = ['pd', 'cc0', 'by', 'by-sa', 'nc', 'nd', 'restricted', 'other', 'unknown'];

export const DEFAULT_SETTINGS: PublicoSettings = {
  preset: 'generic',
  mapping: PRESETS.generic,
  assetFolder: '',
  licences: DEFAULT_LICENCES,
  minWidth: 800,
  language: 'en',
  searchByDefault: true,
  fillWikidata: true,
  specimenBlock: false,
  specimenPosition: 'top',
  specimenCaption: true,
  notClearedValue: 'not-cleared',
  sources: Object.fromEntries(SOURCE_IDS.map((id) => [id, !SOURCE_INFO[id].key])) as Record<SourceId, boolean>,
  keys: { smithsonian: '', europeana: '', harvard: '' },
};

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});

function clean(value: unknown, fallback: string, max = 100): string {
  return typeof value === 'string' ? value.replace(/[\n\r\t]/g, ' ').trim().slice(0, max) : fallback;
}

export function normalizeSettings(raw: unknown): PublicoSettings {
  const d = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const preset: PresetName = d.preset === 'atlas' ? 'atlas' : 'generic';
  const base = PRESETS[preset];
  const rawMap = d.mapping && typeof d.mapping === 'object' ? d.mapping as Record<string, unknown> : {};
  const mapping = {} as Mapping;
  for (const role of ROLES) {
    const r = rawMap[role] && typeof rawMap[role] === 'object' ? rawMap[role] as Record<string, unknown> : {};
    mapping[role] = {
      property: clean(r.property, base[role].property, 60) || base[role].property,
      enabled: typeof r.enabled === 'boolean' ? r.enabled : base[role].enabled,
    };
  }
  const licences = Array.isArray(d.licences) ? d.licences.filter((l): l is LicenceClass => ALL_LICENCES.includes(l as LicenceClass)) : preset === 'atlas' ? STUDY_LICENCES : DEFAULT_LICENCES;
  const minWidth = typeof d.minWidth === 'number' && Number.isFinite(d.minWidth) ? Math.min(6000, Math.max(0, Math.round(d.minWidth))) : DEFAULT_SETTINGS.minWidth;
  const language = clean(d.language, 'en', 12).toLowerCase();
  return {
    preset,
    mapping,
    assetFolder: clean(d.assetFolder, preset === 'atlas' ? '90 Assets' : '', 200).replace(/^\/+|\/+$/g, ''),
    licences,
    minWidth,
    language: /^[a-z-]{2,12}$/.test(language) ? language : 'en',
    searchByDefault: typeof d.searchByDefault === 'boolean' ? d.searchByDefault : true,
    fillWikidata: typeof d.fillWikidata === 'boolean' ? d.fillWikidata : true,
    specimenBlock: typeof d.specimenBlock === 'boolean' ? d.specimenBlock : preset === 'atlas',
    specimenPosition: d.specimenPosition === 'end' ? 'end' : 'top',
    specimenCaption: typeof d.specimenCaption === 'boolean' ? d.specimenCaption : preset !== 'atlas',
    notClearedValue: clean(d.notClearedValue, 'not-cleared', 40) || 'not-cleared',
    sources: Object.fromEntries(SOURCE_IDS.map((id) => {
      const v = obj(d.sources)[id];
      return [id, typeof v === 'boolean' ? v : DEFAULT_SETTINGS.sources[id]];
    })) as Record<SourceId, boolean>,
    keys: Object.fromEntries(KEYED.map((id) => [id, clean(obj(d.keys)[id], '', 200)])) as Record<KeyedSource, string>,
  };
}

/** Switching preset replaces the mapping and the asset folder, nothing else. */
export function applyPreset(s: PublicoSettings, preset: PresetName): PublicoSettings {
  const mapping = {} as Mapping;
  for (const role of ROLES) mapping[role] = { ...PRESETS[preset][role] };
  return { ...s, preset, mapping, assetFolder: preset === 'atlas' ? '90 Assets' : '', specimenBlock: preset === 'atlas', specimenPosition: 'top', specimenCaption: preset !== 'atlas', licences: preset === 'atlas' ? STUDY_LICENCES : DEFAULT_LICENCES };
}

export function allowed(s: PublicoSettings, licence: LicenceClass, width: number): boolean {
  return admits(s.licences, licence) && width >= s.minWidth;
}
