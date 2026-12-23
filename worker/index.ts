import type { ListChange, SyncRequest } from "../shared/types";
import { isOwner } from "./access";
import type { Env } from "./env";

export { SynthStore } from "./store";

const MAX_LINK_LENGTH = 4096;

/** Pages and files are served as static assets; only /api/* and /owner/* reach this code. */
export default {
  async fetch(request, env): Promise<Response> {
    const { pathname, origin } = new URL(request.url);
    const store = env.STORE.get(env.STORE.idFromName("owner"));

    if (pathname === "/api/links" && request.method === "GET") {
      const visible = env.VISITORS_SEE_LINKS === "on";
      return json({ links: visible ? await store.publicLinks() : [] });
    }
    if (!pathname.startsWith("/owner/")) return json({ error: "Not found" }, 404);

    if (!(await isOwner(request, env))) {
      if (pathname === "/owner/login") {
        return new Response("Sign-in is not set up yet, or this email address is not the owner’s.", { status: 403 });
      }
      return json({ error: "Not signed in" }, 401);
    }
    if (pathname === "/owner/login") return Response.redirect(`${origin}/`, 302);
    if (request.method !== "POST") return json({ error: "Not found" }, 404);
    // Stops other websites from sending requests with the owner's sign-in.
    if (request.headers.get("origin") !== origin) return json({ error: "Wrong origin" }, 403);

    const body = await request.json().catch(() => null);
    if (pathname === "/owner/api/read") {
      const link = (body as { link?: unknown } | null)?.link;
      if (typeof link !== "string" || link.length > MAX_LINK_LENGTH) return json({ error: "Bad request" }, 400);
      return json(await store.read(link));
    }
    if (pathname === "/owner/api/sync") {
      if (!isSyncRequest(body)) return json({ error: "Bad request" }, 400);
      return json(await store.sync(body));
    }
    return json({ error: "Not found" }, 404);
  },
} satisfies ExportedHandler<Env>;

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });

function isSyncRequest(body: unknown): body is SyncRequest {
  const { since, changes } = (body ?? {}) as Partial<SyncRequest>;
  return typeof since === "number" && Array.isArray(changes) && changes.every(isListChange);
}

function isListChange(change: Partial<ListChange> | null): change is ListChange {
  if (typeof change?.id !== "string" || typeof change.updatedAt !== "number") return false;
  if ("removed" in change) return change.removed === true;
  return "order" in change && typeof change.order === "number" && typeof change.media === "object";
}
