export type LicenceClass = 'pd' | 'cc0' | 'by' | 'by-sa' | 'nc' | 'nd' | 'restricted' | 'other' | 'unknown';

export type MatchSource = 'wikidata' | 'wikipedia' | 'depicts' | 'creator' | 'category' | 'search';

/** One image as a provider describes it. Every provider returns this shape. */
export interface Candidate {
  provider: string;
  matchedBy: MatchSource;
  id: string;
  title: string;
  thumbUrl: string;
  originalUrl: string;
  width: number;
  height: number;
  mime: string;
  bytes: number;
  creator: string;
  date: string;
  licence: string;
  licenceClass: LicenceClass;
  licenceUrl: string;
  attributionRequired: boolean;
  sourcePage: string;
  institution: string;
  credit: string;
  artworkRights: string;
  description: string;
  wikidata: string;
}

/** What the plugin knows about a note before it searches. */
export interface Subject {
  title: string;
  wikidata: string;
  wikipediaTitle: string;
  wikipediaLang: string;
  makers: string[];
  kind: 'person' | 'work' | 'other';
}

export type Fetcher = (url: string) => Promise<unknown>;
