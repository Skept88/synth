import { useEffect, useRef, useState } from "react";
import { type Player, RATES, SKIP_BACK, SKIP_FORWARD } from "../player/player";
import { formatTime } from "./format";
import { PauseIcon, PlayIcon, SkipIcon } from "./icons";
import { useObservable } from "./use-observable";

export function PlayerBar(props: { player: Player }) {
  const player = useObservable(props.player);
  const { item, status, active } = player;
  if (!item || !status) return null;
  const { position, length, estimated } = status;
  return (
    <div className="bar">
      <button type="button" className="round" aria-label={active ? "Pause" : "Play"} onClick={() => player.toggle()}>
        {active ? <PauseIcon /> : <PlayIcon />}
      </button>
      <p className="bar-title" title={item.media.title}>
        {item.media.title}
      </p>
      <Slider key={item.id} position={position} length={length} onSeek={(seconds) => player.seek(seconds)} />
      <p className="bar-time">
        {formatTime(position)}
        {length !== null && (
          <>
            {" / "}
            {estimated && <abbr title="about">~</abbr>}
            {formatTime(length)}
          </>
        )}
      </p>
      <div className="bar-controls">
        <button type="button" aria-label={`Back ${SKIP_BACK} seconds`} onClick={() => player.skip(-SKIP_BACK)}>
          <SkipIcon seconds={-SKIP_BACK} />
        </button>
        <button type="button" aria-label={`Forward ${SKIP_FORWARD} seconds`} onClick={() => player.skip(SKIP_FORWARD)}>
          <SkipIcon seconds={SKIP_FORWARD} />
        </button>
        <select aria-label="Speed" value={player.rate} onChange={(event) => player.setRate(Number(event.target.value))}>
          {RATES.map((rate) => (
            <option key={rate} value={rate}>
              {rate}×
            </option>
          ))}
        </select>
      </div>
      <StatusLine player={player} />
    </div>
  );
}

/** Shows the position, and jumps when the thumb is let go rather than at every step on the way. */
function Slider({ position, length, onSeek }: { position: number; length: number | null; onSeek: (seconds: number) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const seek = useRef(onSeek);
  const [dragged, setDragged] = useState<number | null>(null);
  useEffect(() => {
    seek.current = onSeek;
  });
  useEffect(() => {
    // The browser's "change" event fires on release; React's onChange fires all the way through.
    const element = input.current;
    const release = () => {
      seek.current(Number(element?.value));
      setDragged(null);
    };
    element?.addEventListener("change", release);
    return () => element?.removeEventListener("change", release);
  }, []);

  const shown = dragged ?? position;
  return (
    <input
      ref={input}
      type="range"
      aria-label="Position"
      aria-valuetext={length === null ? formatTime(shown) : `${formatTime(shown)} of ${formatTime(length)}`}
      min={0}
      max={Math.ceil(length ?? Math.max(position, 1))}
      step={1}
      value={Math.round(shown)}
      disabled={length === null}
      onChange={(event) => setDragged(Number(event.target.value))}
    />
  );
}

function StatusLine({ player }: { player: Player }) {
  const { waitingFor, problem, notice, phase } = player.status!;
  const text = waitingFor?.label ?? problem ?? notice;
  return (
    <div className="bar-status" role="status" hidden={!text}>
      {phase === "blocked" && <strong>Tap to play. </strong>}
      {text}
      {waitingFor && waitingFor.done !== null && <progress aria-label="Voice download" value={waitingFor.done} />}
      {waitingFor?.canSkip && (
        <button type="button" className="text-button" onClick={() => player.skipWaiting()}>
          Use my browser’s voice instead
        </button>
      )}
    </div>
  );
}
