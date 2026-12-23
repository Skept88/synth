"use client";

import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { Library } from "../library/library";
import { Player } from "../player/player";
import { AddLink } from "./add-link";
import { Card } from "./card";
import { EpisodePicker, PasteText } from "./dialogs";
import { OpenIcon } from "./icons";
import { PlayerBar } from "./player-bar";
import { kindOf, QueueCard } from "./queue-card";
import { useObservable } from "./use-observable";
import { Wave } from "./wave";

interface Core {
  library: Library;
  player: Player;
}

export function App() {
  const audio = useRef<HTMLAudioElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [core, setCore] = useState<Core | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !audio.current || !stage.current) return;
    started.current = true;
    const library = new Library();
    const player = new Player(library, audio.current, stage.current);
    setCore({ library, player });
    void library.load();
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

function Intro({ signIn = false }: { signIn?: boolean }) {
  return (
    <header className="intro">
      <div className="top">
        <p className="logo">Synth</p>
        {signIn && <a href="/owner/login">Sign in</a>}
      </div>
      <h1>
        Drop any link. <em>Listen to it like&nbsp;a&nbsp;podcast.</em>
      </h1>
    </header>
  );
}

type OpenDialog = { type: "episodes"; id: string } | { type: "text"; replaceId: string | null } | null;

function Home({ library, player }: Core) {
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

  const { items, connection, settings } = library;
  const signedOut = connection === "signed-out";
  const choosing = dialog?.type === "episodes" ? library.get(dialog.id) : undefined;

  return (
    <main>
      <Intro signIn={signedOut} />
      {settings.isOwner && <AddLink onAdd={add} onPasteText={() => pasteText(null)} />}
      {settings.isOwner ? (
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
      ) : (
        <SharedLinks library={library} />
      )}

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

/** What visitors see: the owner's links, each opening at its own site. */
function SharedLinks({ library }: { library: Library }) {
  return (
    <ul className="cards" aria-label="Links">
      {library.shared.map(({ id, title, source, link, type }) => (
        <Card key={id} title={title} caption={[kindOf({ type }).replace(", read aloud", ""), source].join(" · ")}>
          <div className="card-foot">
            <Wave moving={false} />
            <a className="round" href={link} target="_blank" rel="noreferrer" aria-label={`Open ${title}`}>
              <OpenIcon />
            </a>
          </div>
        </Card>
      ))}
    </ul>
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
