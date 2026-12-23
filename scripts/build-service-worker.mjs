// Gives the service worker the list of files that make up this build.
import { createHash } from "node:crypto";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

const out = new URL("../out/", import.meta.url).pathname;
/** Bigger files, which belong to the voice, are kept once they have been used instead of up front. */
const MAX_BYTES = 1_000_000;

const files = [];
for (const entry of await readdir(out, { recursive: true, withFileTypes: true })) {
  const path = join(entry.parentPath, entry.name);
  const url = `/${path.slice(out.length)}`;
  if (!entry.isFile() || /^\/(sw\.js|_headers|ort\/|pdf-cmaps\/|404)|\.(txt|map)$/.test(url)) continue;
  if ((await stat(path)).size <= MAX_BYTES) files.push(url === "/index.html" ? "/" : url);
}
files.sort();

const hash = createHash("sha256");
for (const url of files) hash.update(url).update(await readFile(join(out, url === "/" ? "index.html" : url)));
const version = hash.digest("hex").slice(0, 12);

const worker = await readFile(join(out, "sw.js"), "utf8");
await writeFile(join(out, "sw.js"), worker.replace('"__VERSION__"', JSON.stringify(version)).replace('["__FILES__"]', JSON.stringify(files)));
console.log(`Service worker ${version}: ${files.length} files for offline use.`);
