# Synth

A personal app that turns links, PDFs and audio files into one listening queue. README.md explains what it does and how to publish it.

## If someone asks for help getting their own copy

They are probably not a coder. Follow "Get your own copy" in README.md, one step per message, and wait for their answer before the next one.

- They do the steps in the Cloudflare dashboard themselves. Never ask for a password, a token or a one-time code.
- Their email address goes only in the Cloudflare settings, never in a file or a commit.
- Check each step by its result: the address opens and shows the demo; **Sign in** sends a code; after the code the page shows an empty queue; a private window still shows only the demo.
- "Sign-in is not set up yet" means `OWNER_EMAIL`, `ACCESS_TEAM_DOMAIN` or `ACCESS_AUD` is missing or wrong. The team domain starts with `https://` and has no path.
- To try it here first: `npm install && npm run build && npm start`, then http://localhost:8787.

## How it is put together

- `src/` is a static Next.js site. `worker/` is one Cloudflare Worker with one Durable Object, which reads links and holds the owner's list. `shared/` is used by both.
- `src/player/player.ts` is the only thing the screen talks to. It picks one of three engines: audio, read-aloud or YouTube. The screen doesn't know which one is playing.
- `src/demo/` is what visitors get: the same queue and player with samples and no server.

## Rules to keep

- Only `/owner/*` may touch the owner's list or read links, and it must check the sign-in first.
- The server answers with small JSON, never with bytes from another site.
- Text from other sites is shown as text, never as HTML.
- Audio plays from its own address. YouTube stays visible in its official player.
- No cross-origin isolation headers (COOP/COEP): they break YouTube and most podcast audio.
- No tracking, and no copies of personal settings in the repository.

## Checks

`npm run typecheck`, `npm test`, `npm run build`, then `npm start` with `npx playwright test --project=desktop` and `--project=phone`.
