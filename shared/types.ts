import type { ReadErrorCode } from "./errors";

export interface Episode {
  title: string;
  audioUrl: string;
  /** Seconds, when the feed says. */
  length: number | null;
  /** ISO date, when the feed says. */
  published: string | null;
}

export interface Audio {
  type: "audio";
  title: string;
  source: string;
  length: number | null;
  audioUrl: string;
  /** True for a podcast episode, false for a plain audio file. */
  episode: boolean;
}

export interface Article {
  type: "article";
  title: string;
  source: string;
  text: string;
  /** Language tag the page declares, such as "en-GB". */
  lang: string | null;
}

export interface Feed {
  type: "feed";
  title: string;
  source: string;
  episodes: Episode[];
}

export interface YouTubeVideo {
  type: "youtube";
  title: string;
  source: string;
  videoId: string;
  /** Unknown until the player has loaded the video. */
  length: number | null;
}

/** What the server answers when asked to read a link. */
export type ReadResult = Audio | Article | Feed | YouTubeVideo;

export interface ReadFailure {
  type: "error";
  code: ReadErrorCode;
  message: string;
}

/** Something that can be played. */
export type Playable = Audio | Article | YouTubeVideo;

/** A playable entry of the owner's list, as shared between the owner's devices. */
export interface ListItem {
  id: string;
  /** Position in the list; lower comes first. */
  order: number;
  /** Milliseconds; when two devices changed the same entry, the later change wins. */
  updatedAt: number;
  /** The link it came from, or null for pasted text. */
  link: string | null;
  media: Playable;
}

export interface RemovedItem {
  id: string;
  updatedAt: number;
  removed: true;
}

export type ListChange = ListItem | RemovedItem;

export interface SyncRequest {
  /** The newest revision this device has seen; 0 for none. */
  since: number;
  changes: ListChange[];
}

export interface SyncResponse {
  revision: number;
  changes: ListChange[];
}

/** What visitors may see of the list. */
export interface PublicLink {
  id: string;
  title: string;
  source: string;
  link: string;
  type: Playable["type"];
}
