import { type FormEvent, useEffect, useRef, useState } from "react";
import { classifyLink } from "../../shared/classify";

interface AddLinkProps {
  onAdd: (link: string) => void;
  /** Answers false when the file can't be played. */
  onAddFile: (file: File) => Promise<boolean>;
  onPasteText: () => void;
}

/** The one place to add things: a link, or a file. Both can also be dropped, and links pasted, anywhere on the page. */
export function AddLink({ onAdd, onAddFile, onPasteText }: AddLinkProps) {
  const input = useRef<HTMLInputElement>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<"link" | "file" | null>(null);
  const [dropping, setDropping] = useState(false);

  const add = (text: string) => {
    const link = text.trim().split(/\s*\n\s*/)[0];
    const valid = classifyLink(link).type !== "invalid";
    setProblem(valid ? null : "link");
    if (valid) onAdd(link);
    return valid;
  };
  const addFiles = async (files: Iterable<File>) => {
    setProblem(null);
    for (const file of files) {
      const added = await onAddFile(file).catch(() => false);
      if (!added) setProblem("file");
    }
  };
  const latest = useRef({ add, addFiles });
  useEffect(() => {
    latest.current = { add, addFiles };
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
      if (text.trim()) latest.current.add(text);
    });
    on("dragover", (event) => {
      if (dialogOpen() || !event.dataTransfer?.types.some((type) => type === "text/uri-list" || type === "text/plain" || type === "Files")) return;
      event.preventDefault();
      setDropping(true);
    });
    on("dragleave", (event) => event.relatedTarget === null && setDropping(false));
    on("drop", (event) => {
      setDropping(false);
      if (dialogOpen()) return;
      if (event.dataTransfer?.files.length) {
        event.preventDefault();
        void latest.current.addFiles([...event.dataTransfer.files]);
        return;
      }
      const text = event.dataTransfer?.getData("text/uri-list") || event.dataTransfer?.getData("text/plain");
      if (!text) return;
      event.preventDefault();
      latest.current.add(text);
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
          aria-describedby="add-note"
          aria-invalid={problem === "link"}
          placeholder={dropping ? "Drop it here" : "Paste a link"}
          onChange={() => setProblem(null)}
        />
        <button type="submit" className="button strong">
          Add to queue
        </button>
      </div>
      <input
        ref={filePicker}
        type="file"
        accept="application/pdf,.pdf,audio/*,.mp3,.m4a,.m4b,.aac,.ogg,.opus,.wav,.flac"
        multiple
        hidden
        onChange={(event) => {
          void addFiles([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
      <p id="add-note" className="add-note" role="status">
        {problem === "file" && "Only audio files and PDFs can be added. "}
        {problem !== "link" && (
          <button type="button" className="quiet-button" onClick={() => filePicker.current?.click()}>
            {problem === "file" ? "Choose another" : "or choose a PDF or audio file"}
          </button>
        )}
        {problem === "link" && (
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
