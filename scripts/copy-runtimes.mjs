// Puts files that the voice and the PDF reader load while running on this site, so nothing depends on a public CDN.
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

// Character tables for PDFs in Chinese, Japanese and Korean, loaded only when a PDF needs them.
const pdfjs = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
await cp(join(pdfjs, "cmaps"), new URL("../public/pdf-cmaps/", import.meta.url).pathname, { recursive: true });
