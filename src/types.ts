export type LicenceClass = 'pd' | 'cc0' | 'by' | 'by-sa' | 'nc' | 'nd' | 'restricted' | 'other' | 'unknown';

export type MatchSource = 'wikidata' | 'wikipedia' | 'depicts' | 'creator' | 'category' | 'search'
  // museum-id: the museum's own record, reached through an ID on Wikidata. museum: a search at a museum.
  // archive: a library or archive search. openverse: openly licensed images from many sites.
  | 'museum-id' | 'museum' | 'archive' | 'openverse';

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
  /** Words that say what the file is, such as its Commons categories. Used for ranking only. */
  tags?: string;
}

/** What the plugin knows about a note before it searches. */
export interface Subject {
  title: string;
  wikidata: string;
  wikipediaTitle: string;
  wikipediaLang: string;
  makers: string[];
  kind: 'person' | 'work' | 'place' | 'other';
  /** What the note's own properties say it is about, if anything. */
  hint?: import('./profile.ts').Profile | '';
}

export type Fetcher = (url: string) => Promise<unknown>;

/** One listing read a page at a time. Pagers share a seen set, so a page never repeats an image. */
export interface Pager {
  readonly matchedBy: MatchSource;
  readonly label: string;
  done: boolean;
  next(): Promise<Candidate[]>;
}
