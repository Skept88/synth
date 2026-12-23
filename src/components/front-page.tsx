const REPOSITORY = "Skept88/synth";
const CODE = `https://github.com/${REPOSITORY}`;
const PROMPT =
  "Help me get my own copy of Synth running. Read README.md and CLAUDE.md first, then walk me through putting it on my own free Cloudflare account, locked to my own email. I'm not a coder, so take it one step at a time.";
const BUILD_WITH_CLAUDE = `https://claude.ai/code?${new URLSearchParams({ prompt: PROMPT, repositories: REPOSITORY })}`;

/** What a visitor, who isn't the owner, sees at the top and bottom of the demo. */
export function VisitorLinks() {
  return (
    <nav className="visitor-links">
      <a href={CODE}>Get the code</a>
      <a href="/owner/login">Sign in</a>
    </nav>
  );
}

export function GetYourOwn() {
  return (
    <section className="own" aria-labelledby="own-title">
      <h2 id="own-title">
        <span className="accent">Get</span> your own
      </h2>
      <p>
        Synth is a personal app: each copy belongs to one person. The code is on GitHub, and Claude can set up a copy for you
        on a free Cloudflare account, locked to your own email.
      </p>
      <div className="card-actions">
        <a className="button" href={BUILD_WITH_CLAUDE}>
          Build it with Claude
        </a>
        <a className="button" href={CODE}>
          See the code on GitHub
        </a>
      </div>
    </section>
  );
}
