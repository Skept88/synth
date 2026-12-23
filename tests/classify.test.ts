import { describe, expect, it } from "vitest";
import { classifyLink } from "../shared/classify";

describe("classifyLink", () => {
  it.each([
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s",
    "https://youtu.be/dQw4w9WgXcQ?si=abc",
    "https://m.youtube.com/shorts/dQw4w9WgXcQ",
    "https://music.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/live/dQw4w9WgXcQ",
    "youtube.com/embed/dQw4w9WgXcQ",
  ])("finds the video in %s", (link) => {
    expect(classifyLink(link)).toEqual({ type: "youtube", videoId: "dQw4w9WgXcQ" });
  });

  it("does not mistake lookalike sites for YouTube", () => {
    expect(classifyLink("https://notyoutube.com/watch?v=dQw4w9WgXcQ").type).toBe("web");
    expect(classifyLink("https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ").type).toBe("web");
  });

  it("reads Apple Podcasts shows and episodes", () => {
    expect(classifyLink("https://podcasts.apple.com/gb/podcast/some-show/id123456")).toEqual({
      type: "apple-podcast",
      showId: "123456",
      episodeId: null,
      country: "gb",
    });
    expect(classifyLink("https://podcasts.apple.com/us/podcast/x/id123456?i=1000987")).toMatchObject({
      showId: "123456",
      episodeId: "1000987",
    });
  });

  it("recognises Spotify and social sites", () => {
    expect(classifyLink("https://open.spotify.com/episode/abc").type).toBe("spotify");
    expect(classifyLink("https://x.com/someone/status/1")).toEqual({ type: "social", site: "X" });
    expect(classifyLink("https://www.instagram.com/p/abc/")).toEqual({ type: "social", site: "Instagram" });
  });

  it("treats other links as web pages and adds a missing https", () => {
    expect(classifyLink("example.com/post")).toEqual({ type: "web", url: "https://example.com/post" });
    expect(classifyLink("  http://example.com:8080/a.mp3 ")).toEqual({ type: "web", url: "http://example.com:8080/a.mp3" });
  });

  it.each(["", "hello", "two words.com", "javascript:alert(1)", "ftp://example.com/a", "file:///etc/passwd", "mailto:a@b.co"])(
    "refuses %j",
    (input) => expect(classifyLink(input)).toEqual({ type: "invalid" }),
  );
});
