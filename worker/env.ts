import type { SynthStore } from "./store";

export interface Env {
  STORE: DurableObjectNamespace<SynthStore>;
  ASSETS: Fetcher;
  VISITORS_SEE_LINKS: string;
  /** The only email address that may use the app. */
  OWNER_EMAIL?: string;
  /** Such as https://your-team.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN?: string;
  /** The Access application's audience tag. */
  ACCESS_AUD?: string;
}
