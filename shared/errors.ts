export type ReadErrorCode =
  | "bad-link"
  | "private-address"
  | "not-found"
  | "unreachable"
  | "timeout"
  | "too-large"
  | "login"
  | "paywall"
  | "blocked"
  | "spotify"
  | "social"
  | "unsupported"
  | "no-text"
  | "no-episodes"
  | "video-unavailable";

/** A link that can't be turned into something to listen to. The message is shown to the listener as is. */
export class ReadError extends Error {
  constructor(
    readonly code: ReadErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ReadError";
  }
}
