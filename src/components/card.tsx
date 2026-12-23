import type { ReactNode } from "react";

interface CardProps {
  title: string;
  /** The line under the card. */
  caption: ReactNode;
  children: ReactNode;
  playing?: boolean;
  busy?: boolean;
  actions?: ReactNode;
}

/** The frame that all cards share: a title whose first word is purple, a body, and a line underneath. */
export function Card({ title, caption, children, playing = false, busy = false, actions }: CardProps) {
  const [first, ...rest] = title.split(" ");
  return (
    <li className="entry">
      <article className={playing ? "card playing" : "card"} aria-busy={busy} aria-label={title}>
        <h2 title={title}>
          <span className="accent">{first}</span> {rest.join(" ")}
        </h2>
        {children}
      </article>
      <div className="caption">
        <p>{caption}</p>
        {actions}
      </div>
    </li>
  );
}
