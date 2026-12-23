import { memo, useMemo } from "react";
import type { Playable } from "../../shared/types";
import type { QueueItem, ReadyItem } from "../library/items";
import type { Library } from "../library/library";
import type { Player } from "../player/player";
import { articleSpeech } from "../speech/article-speech";
import { estimateLength } from "../speech/timeline";
import { Card } from "./card";
import { formatTime, siteOf } from "./format";
import { EarlierIcon, LaterIcon, PauseIcon, PlayIcon, RemoveIcon } from "./icons";
import { useObservable } from "./use-observable";
import { Wave } from "./wave";

export interface CardActions {
  onRemove: (id: string) => void;
  onPasteText: (id: string) => void;
  onChooseEpisode: (id: string) => void;
}

interface QueueCardProps extends CardActions {
  item: QueueItem;
  first: boolean;
  last: boolean;
  library: Library;
  player: Player;
}

export const QueueCard = memo(function QueueCard(props: QueueCardProps) {
  const { item, library } = props;
  switch (item.state) {
    case "ready":
      return <ReadyCard {...props} item={item} />;
    case "loading":
      return (
        <Card title={nameOf(item)} caption={item.fileName ? "Reading the PDF…" : "Reading the link…"} busy actions={<Arrange {...props} name={nameOf(item)} />}>
          <div className="card-foot">
            <Wave moving={false} />
          </div>
        </Card>
      );
    case "choosing":
      return (
        <Card title={item.feed.title} caption="Podcast, no episode chosen yet" actions={<Arrange {...props} name={item.feed.title} />}>
          <div className="card-actions">
            <button type="button" className="button" onClick={() => props.onChooseEpisode(item.id)}>
              Choose an episode
            </button>
          </div>
        </Card>
      );
    case "failed": {
      const { code, message } = item.failure;
      return (
        <Card title={item.fileName ? "Can’t read this PDF" : "Can’t read this link"} caption={nameOf(item)} actions={<Arrange {...props} name={nameOf(item)} />}>
          <p className="reason">{message}</p>
          <div className="card-actions">
            <button type="button" className="button" onClick={() => props.onPasteText(item.id)}>
              Paste the text instead
            </button>
            {code === "signed-out" && (
              <a className="button" href="/owner/login">
                Sign in
              </a>
            )}
            {["offline", "signed-out", "timeout", "unreachable"].includes(code) && (
              <button type="button" className="button" onClick={() => library.retry(item.id)}>
                Try again
              </button>
            )}
          </div>
        </Card>
      );
    }
  }
});

function ReadyCard({ item, ...props }: QueueCardProps & { item: ReadyItem }) {
  const player = useObservable(props.player);
  const { media } = item;
  const isCurrent = player.item?.id === item.id;
  const status = isCurrent ? player.status : null;
  const active = isCurrent && player.active;

  const estimate = useMemo(() => (media.type === "article" ? estimateLength(articleSpeech(media).sentences) : null), [media]);
  const known = props.library.progressOf(item.id).length ?? (media.type === "article" ? null : media.length);
  const length = status?.length ? { seconds: status.length, estimated: status.estimated } : lengthOf(known, estimate);
  const time = length && `${length.estimated ? "about " : ""}${formatTime(length.seconds)}`;

  return (
    <Card
      title={media.title}
      playing={active}
      caption={
        <>
          {[kindOf(media), media.source, time].filter(Boolean).join(" · ")}
          {media.type === "youtube" && <span className="small-print">Stops when the screen locks (YouTube’s rule)</span>}
        </>
      }
      actions={<Arrange {...props} item={item} name={media.title} />}
    >
      <div className="card-foot">
        {status?.phase === "blocked" ? <span className="tap">Tap to play</span> : <Wave moving={status?.phase === "playing"} />}
        <button type="button" className="round" aria-label={`${active ? "Pause" : "Play"} ${media.title}`} onClick={() => player.toggle(item.id)}>
          {active ? <PauseIcon /> : <PlayIcon />}
        </button>
      </div>
    </Card>
  );
}

const nameOf = ({ fileName, link }: QueueItem) => fileName ?? siteOf(link ?? "");

function lengthOf(known: number | null | undefined, estimate: number | null) {
  if (known) return { seconds: known, estimated: false };
  return estimate ? { seconds: estimate, estimated: true } : null;
}

export function kindOf(media: Pick<Playable, "type"> & { episode?: boolean }): string {
  if (media.type === "article") return "Article, read aloud";
  if (media.type === "youtube") return "YouTube video";
  return media.episode ? "Podcast episode" : "Audio file";
}

function Arrange({ item, name, first, last, library, onRemove }: Pick<QueueCardProps, "item" | "first" | "last" | "library" | "onRemove"> & { name: string }) {
  return (
    <div className="arrange">
      <button type="button" aria-label={`Move ${name} earlier`} title="Move earlier" aria-disabled={first} onClick={() => library.move(item.id, -1)}>
        <EarlierIcon />
      </button>
      <button type="button" aria-label={`Move ${name} later`} title="Move later" aria-disabled={last} onClick={() => library.move(item.id, 1)}>
        <LaterIcon />
      </button>
      <button type="button" aria-label={`Remove ${name}`} title="Remove" onClick={() => onRemove(item.id)}>
        <RemoveIcon />
      </button>
    </div>
  );
}
