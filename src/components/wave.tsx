const HEIGHTS = [5, 7, 11, 9, 15, 25, 14, 21, 26, 12, 15, 7, 7, 5, 5, 6, 9, 9, 16, 9, 17, 24, 11, 17];

/** The sound wave on a card: dots at rest, moving bars while playing. */
export function Wave({ moving }: { moving: boolean }) {
  return (
    <span className={moving ? "wave moving" : "wave"} aria-hidden="true">
      {HEIGHTS.map((height, i) => (
        <span key={i} style={{ "--height": `${height}px`, "--delay": `${-((i * 37) % 24) / 20}s` } as React.CSSProperties} />
      ))}
    </span>
  );
}
