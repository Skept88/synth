import { type FormEvent, useEffect, useRef, useState } from "react";
import { classifyLink } from "../../shared/classify";

interface AddLinkProps {
  onAdd: (link: string) => void;
  onPasteText: () => void;
}

/** The link box. Links can also be dropped, or pasted anywhere on the page. */
export function AddLink({ onAdd, onPasteText }: AddLinkProps) {
  const input = useRef<HTMLInputElement>(null);
  const [notALink, setNotALink] = useState(false);
  const [dropping, setDropping] = useState(false);

  const add = (text: string) => {
    const link = text.trim().split(/\s*\n\s*/)[0];
    const valid = classifyLink(link).type !== "invalid";
    setNotALink(!valid);
    if (valid) onAdd(link);
    return valid;
  };
  const latestAdd = useRef(add);
  useEffect(() => {
    latestAdd.current = add;
  });

  useEffect(() => {
    const listening = new AbortController();
    const on = <K extends keyof WindowEventMap>(type: K, listener: (event: WindowEventMap[K]) => void) =>
      addEventListener(type, listener, { signal: listening.signal });
    const dialogOpen = () => document.querySelector("dialog[open]") !== null;

    on("paste", (event) => {
      const target = event.target as HTMLElement;
      if (dialogOpen() || target.closest("input, textarea")) return;
      const text = event.clipboardData?.getData("text") ?? "";
      if (text.trim()) latestAdd.current(text);
    });
    on("dragover", (event) => {
      if (dialogOpen() || !event.dataTransfer?.types.some((type) => type === "text/uri-list" || type === "text/plain")) return;
      event.preventDefault();
      setDropping(true);
    });
    on("dragleave", (event) => event.relatedTarget === null && setDropping(false));
    on("drop", (event) => {
      setDropping(false);
      if (dialogOpen()) return;
      const text = event.dataTransfer?.getData("text/uri-list") || event.dataTransfer?.getData("text/plain");
      if (!text) return;
      event.preventDefault();
      latestAdd.current(text);
    });
    return () => listening.abort();
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (input.current && add(input.current.value)) input.current.value = "";
  };

  return (
    <form className={dropping ? "add dropping" : "add"} onSubmit={submit} noValidate>
      <div className="add-box">
        <input
          ref={input}
          id="link"
          type="url"
          inputMode="url"
          autoComplete="off"
          aria-label="Link"
          aria-describedby="link-problem"
          aria-invalid={notALink}
          placeholder={dropping ? "Drop it here" : "Paste a link"}
          onChange={() => setNotALink(false)}
        />
        <button type="submit" className="button strong">
          Add to queue
        </button>
      </div>
      <p id="link-problem" className="problem" role="status">
        {notALink && (
          <>
            That doesn’t look like a link.{" "}
            <button type="button" className="text-button" onClick={onPasteText}>
              Paste the text instead
            </button>
          </>
        )}
      </p>
    </form>
  );
}
