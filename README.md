# Synth

Drop in a link and listen to it like a podcast. Synth takes articles, podcasts, audio files, PDFs and YouTube videos, keeps them in one queue, and remembers where you stopped. It runs in a browser, on a computer or a phone, and can be added to the home screen.

Each copy of Synth belongs to one person. Only that person's email address can sign in. Everyone else sees a demo.

![Synth on a computer](screenshots/desktop.png)

## Get your own copy

**With Claude.** Open [this link](https://claude.ai/code?prompt=Help+me+get+my+own+copy+of+Synth+running.+Read+README.md+and+CLAUDE.md+first%2C+then+walk+me+through+putting+it+on+my+own+free+Cloudflare+account%2C+locked+to+my+own+email.+I%27m+not+a+coder%2C+so+take+it+one+step+at+a+time.&repositories=Skept88%2Fsynth). You need a Claude account that includes Claude Code. Claude reads this repository and walks you through the steps below.

**By yourself.** Follow the steps below. They take no code.

### 1. Put it on Cloudflare

You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account and a free [GitHub](https://github.com/signup) account.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Skept88/synth)

The button copies this repository to your GitHub account and publishes it. If it asks for commands, the build command is `npm run build` and the deploy command is `npx wrangler deploy`.

If the repository is already in your own GitHub account, use **Workers & Pages > Create > Import a repository** in the Cloudflare dashboard instead, with the same two commands.

At the end you get an address such as `https://synth.your-name.workers.dev`. It shows the demo. Nobody can sign in yet, not even you.

### 2. Lock it to your email

Sign-in is done by Cloudflare Access, which emails you a one-time code. Synth has no passwords and no sign-up.

1. In the Cloudflare dashboard open **Zero Trust**. The first time, choose a team name and the free plan. Cloudflare may ask for a payment method even for the free plan.
2. Go to **Access controls > Applications > Create new application**, choose the self-hosted kind, and add a public hostname: the address of your Synth, with the path `owner/*`.
3. Add a policy with the action **Allow** that includes **Emails** and only your own address.
4. For the login method, choose **One-time PIN**.
5. Save, then copy the application's **Audience (AUD) tag** from its settings.
6. Go to **Workers & Pages > synth > Settings > Variables and Secrets** and add three values:

| Name | Value |
| --- | --- |
| `OWNER_EMAIL` | your email address |
| `ACCESS_TEAM_DOMAIN` | `https://your-team-name.cloudflareaccess.com` |
| `ACCESS_AUD` | the AUD tag |

Open your Synth and press **Sign in**. Until all three values are right, Synth refuses everyone.

**If Cloudflare doesn't accept the path.** Its instructions say an Access application needs a domain that is active in your account, and don't say whether a path on a free `workers.dev` address works. There are two ways around it:

- Add a domain you own to Cloudflare, connect it under **Workers & Pages > synth > Settings > Domains & Routes**, and use that address in step 2.
- Lock the whole site: **Workers & Pages > synth > Access > Protect this Worker behind Access > All traffic**. Visitors then see a login page and not the demo.

### 3. Put it on your phone

Open your address on the phone and sign in. On an iPhone use **Share > Add to Home Screen** in Safari. On Android use **Add to Home screen** in Chrome's menu.

## What the free plan allows

| Limit | Free plan | What it means here |
| --- | --- | --- |
| Requests | 100,000 a day | Opening the app takes a few dozen at most, and pages are mostly served from the phone after that |
| Processor time | 10 ms per request, 30 s in a Durable Object | Articles are read in the Durable Object because they need more than 10 ms |
| Memory | 128 MB | Pages over 5 MB and feeds over 12 MB are not read whole |
| File size | 25 MB | The voice engine's largest file is 22 MB |
| Storage | 5 GB | The shared queue holds text only |

If a daily limit is reached, reading new links stops until the next day. Nothing is charged on the free plan. Podcasts and videos come straight from their own servers and don't count.

## How it behaves

- **Articles and PDFs** are read aloud. If the device has a graphics chip the browser can use, Synth downloads a natural voice once (about 330 MB, English only). Otherwise it uses the voice built into the browser, which may stop when the screen locks.
- **YouTube** plays in YouTube's own visible player and stops when the screen locks. That is YouTube's rule.
- **PDFs and audio files** you add stay on the device you added them on. PDFs that are only pictures of pages can't be read.
- **Links** you add appear on all devices where you are signed in. Positions are kept on each device.
- **Paywalls and logins** are not bypassed. The card says why a page can't be read and lets you paste the text.
- There is no tracking.

## Run it on a computer

You need [Node.js](https://nodejs.org) 22.13 or newer.

```sh
npm install
npm run build
npm start
```

Open <http://localhost:8787>. The front page is the demo. **Sign in** lets you in without an email, because a stand-in replaces Cloudflare Access on your own computer.

```sh
npm run typecheck
npm test                                  # link types, address checks, sign-in, text to speech
npx playwright test --project=desktop     # the real app in Chrome, with real links; needs npm start
npx playwright test --project=phone
```

## A note on safety

The server only opens `http` and `https` links. It looks up each address first, refuses private and internal ones, and does that again on every redirect. A Cloudflare Worker can't tie its connection to the address it just checked, so a site that changes its address between the two could pass that check. In that case Cloudflare's own network is what blocks private addresses. If you move Synth to another host, add that tie first (`worker/reader/safe-fetch.ts`).

## Licence

[MIT](LICENSE). The fonts have their own licence, in `src/fonts`.
