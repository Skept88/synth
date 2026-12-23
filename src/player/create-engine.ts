import type { Playable } from "../../shared/types";
import { AudioEngine } from "./audio-engine";
import type { Engine, EngineContext } from "./engine";
import { ReadAloudEngine } from "./read-aloud-engine";
import { YouTubeEngine } from "./youtube-engine";

export function createEngine(media: Playable, context: EngineContext): Engine {
  switch (media.type) {
    case "audio":
      return new AudioEngine(media, context);
    case "article":
      return new ReadAloudEngine(media, context);
    case "youtube":
      return new YouTubeEngine(media, context);
  }
}
