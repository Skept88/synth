/// <reference lib="webworker" />
import { env, KokoroTTS } from "kokoro-js";
import type { VoiceReply, VoiceRequest } from "./voice";

const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
const VOICE = "af_heart";

declare const self: DedicatedWorkerGlobalScope;
const reply = (message: VoiceReply, transfer: Transferable[] = []) => self.postMessage(message, transfer);

let tts: Promise<KokoroTTS> | null = null;

self.onmessage = async ({ data }: MessageEvent<VoiceRequest>) => {
  try {
    tts ??= load(data.runtime);
    const { audio, sampling_rate } = await (await tts).generate(data.text, { voice: VOICE });
    const samples = toInt16(audio);
    reply({ id: data.id, samples, sampleRate: sampling_rate }, [samples.buffer]);
  } catch (error) {
    reply({ id: data.id, error: String(error) });
  }
};

async function load(runtime: string): Promise<KokoroTTS> {
  // The runtime comes from this site instead of a public CDN, so it also works offline.
  env.wasmPaths = runtime;
  const progress_callback = (event: { status: string; file?: string; loaded?: number; total?: number }) => {
    if (event.status === "progress" && event.file?.endsWith(".onnx") && event.total) {
      reply({ loaded: event.loaded ?? 0, total: event.total });
    }
  };
  if (await hasGpu()) {
    try {
      const gpu = await KokoroTTS.from_pretrained(MODEL, { dtype: "fp32", device: "webgpu", progress_callback });
      // Some graphics chips load the model and then produce silence or noise-free garbage.
      const { audio } = await gpu.generate("Ready.", { voice: VOICE });
      if (audio.some((sample: number) => Math.abs(sample) > 0.01) && !audio.some(Number.isNaN)) return gpu;
      console.warn("The graphics chip gave no usable speech; using the processor instead.");
    } catch (error) {
      console.warn("The voice can't use the graphics chip; using the processor instead.", error);
    }
  }
  return KokoroTTS.from_pretrained(MODEL, { dtype: "q8", device: "wasm", progress_callback });
}

async function hasGpu(): Promise<boolean> {
  const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  return Boolean(await gpu?.requestAdapter().catch(() => null));
}

function toInt16(audio: Float32Array): Int16Array<ArrayBuffer> {
  const samples = new Int16Array(audio.length);
  for (let i = 0; i < audio.length; i++) samples[i] = Math.max(-1, Math.min(1, audio[i])) * 32767;
  return samples;
}
