"use client";

import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { createDemoEngine, createDemoLibrary } from "../demo/demo";
import { Library } from "../library/library";
import { createEngine } from "../player/create-engine";
import { Player } from "../player/player";
import { AddLink } from "./add-link";
import { EpisodePicker, PasteText } from "./dialogs";
import { GetYourOwn, VisitorLinks } from "./front-page";
import { PlayerBar } from "./player-bar";
import { QueueCard } from "./queue-card";
import { useObservable } from "./use-observable";

interface Core {
  library: Library;
  player: Player;
  /** A visitor's demo: nothing is played, saved or sent. */
  demo: boolean;
}

export function App() {
  const audio = useRef<HTMLAudioElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [core, setCore] = useState<Core | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !audio.current || !stage.current) return;
    started.current = true;
    void start(audio.current, stage.current, setCore);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") void navigator.serviceWorker.register("/sw.js");
  }, []);

  return (
    <>
      {core ? <Home {...core} /> : <Intro />}
      <section className="player" aria-label="Player">
        <div className="stage" ref={stage} />
        {core && <PlayerBar player={core.player} />}
      </section>
      <audio ref={audio} />
    </>
  );
}

/** Opens the owner's queue, or the demo for everyone else. */
async function start(audio: HTMLAudioElement, stage: HTMLElement, open: (core: Core) => void) {
  const library = new Library();
  let opened = false;
  const openQueue = () => {
    if (opened || !library.loaded || !library.settings.isOwner) return;
    opened = true;
    open({ library, player: new Player(library, audio, stage, createEngine), demo: false });
  };
  // A known owner's queue opens at once from this device; a new sign-in waits for the server's answer.
  library.subscribe(openQueue);
  await library.load();
  if (opened) return;
  opened = true;
  const demo = createDemoLibrary();
  await demo.load();
  open({ library: demo, player: new Player(demo, audio, stage, createDemoEngine), demo: true });
}

function Intro({ children }: { children?: ReactNode }) {
  return (
    <header className="intro">
      <div className="top">
        <p className="logo">Synth</p>
        {children}
      </div>
      <h1>
        Drop any link. <em>Listen to it like&nbsp;a&nbsp;podcast.</em>
      </h1>
    </header>
  );
}

type OpenDialog = { type: "episodes"; id: string } | { type: "text"; replaceId: string | null } | null;

function Home({ library, player, demo }: Core) {
  useObservable(library);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const awaitingFeed = useFeedOpener(library, setDialog);

  const add = (link: string) => {
    awaitingFeed.current = library.addLink(link);
  };
  const remove = useCallback(
    (id: string) => {
      library.remove(id);
      document.getElementById("link")?.focus({ preventScroll: true });
    },
    [library],
  );
  const pasteText = useCallback((replaceId: string | null) => setDialog({ type: "text", replaceId }), []);
  const chooseEpisode = useCallback((id: string) => setDialog({ type: "episodes", id }), []);

  const { items, connection } = library;
  const choosing = dialog?.type === "episodes" ? library.get(dialog.id) : undefined;

  return (
    <main>
      <Intro>
        {demo && <VisitorLinks />}
        {!demo && connection === "signed-out" && <a href="/owner/login">Sign in</a>}
      </Intro>
      <AddLink onAdd={add} onAddFile={(file) => library.addFile(file)} onPasteText={() => pasteText(null)} />
      {demo && <p className="demo-note">This is a demo to try out. Playback is simulated, and nothing is saved.</p>}
      <ul className="cards" aria-label="Queue">
          {items.map((item, i) => (
            <QueueCard
              key={item.id}
              item={item}
              first={i === 0}
              last={i === items.length - 1}
              library={library}
              player={player}
              onRemove={remove}
              onPasteText={pasteText}
              onChooseEpisode={chooseEpisode}
            />
          ))}
        </ul>
      {demo && <GetYourOwn />}

      {choosing?.state === "choosing" && (
        <EpisodePicker
          feed={choosing.feed}
          onPick={(episode) => {
            library.pickEpisode(choosing.id, episode);
            setDialog(null);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === "text" && (
        <PasteText
          onAdd={(text) => {
            library.addText(text, dialog.replaceId);
            setDialog(null);
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </main>
  );
}

/** Opens the episode list by itself when the link that was just added turns out to be a podcast. */
function useFeedOpener(library: Library, open: (dialog: OpenDialog) => void): RefObject<string | null> {
  const awaiting = useRef<string | null>(null);
  useEffect(
    () =>
      library.subscribe(() => {
        const item = library.get(awaiting.current);
        if (!item || item.state === "loading") return;
        awaiting.current = null;
        if (item.state === "choosing") open({ type: "episodes", id: item.id });
      }),
    [library, open],
  );
  return awaiting;
}
