// Puts the speech runtime's files on this site, so the voice doesn't depend on a public CDN.
import { cp, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const requireFromKokoro = createRequire(createRequire(import.meta.url).resolve("kokoro-js"));
const source = dirname(requireFromKokoro.resolve("@huggingface/transformers"));
const target = new URL("../public/ort/", import.meta.url).pathname;

await mkdir(target, { recursive: true });
for (const file of ["ort-wasm-simd-threaded.jsep.mjs", "ort-wasm-simd-threaded.jsep.wasm"]) {
  await cp(join(source, file), join(target, file));
}
