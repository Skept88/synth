import { type ReactNode, useEffect, useId, useRef } from "react";
import type { Episode, Feed } from "../../shared/types";
import { formatTime } from "./format";
import { RemoveIcon } from "./icons";

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && dialog.current?.close()}
    >
      <div className="dialog">
        <header>
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="plain" aria-label="Close" onClick={() => dialog.current?.close()}>
            <RemoveIcon />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function EpisodePicker({ feed, onPick, onClose }: { feed: Feed; onPick: (episode: Episode) => void; onClose: () => void }) {
  return (
    <Dialog title={feed.title} onClose={onClose}>
      <p className="hint">Choose an episode. Newest first.</p>
      <ul className="episodes">
        {feed.episodes.map((episode, i) => (
          <li key={i}>
            <button type="button" onClick={() => onPick(episode)}>
              <span className="episode-title">{episode.title}</span>
              <span className="episode-details">
                {[
                  episode.published && new Date(episode.published).toLocaleDateString(undefined, { dateStyle: "medium" }),
                  episode.length && formatTime(episode.length),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

export function PasteText({ onAdd, onClose }: { onAdd: (text: string) => void; onClose: () => void }) {
  return (
    <Dialog title="Paste the text instead" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const text = String(new FormData(event.currentTarget).get("text"));
          if (/[\p{L}\p{N}]/u.test(text)) onAdd(text);
        }}
      >
        <label htmlFor="pasted-text" className="hint">
          Copy the text from the page and paste it here. The first line becomes the title.
        </label>
        <textarea id="pasted-text" name="text" rows={10} required autoFocus />
        <button type="submit" className="button strong">
          Add to queue
        </button>
      </form>
    </Dialog>
  );
}
