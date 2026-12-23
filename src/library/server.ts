import type { ReadFailure, ReadResult, SyncRequest, SyncResponse } from "../../shared/types";

/** Thrown when the server can't be asked: no sign-in, or no connection. */
export class ServerProblem extends Error {
  constructor(readonly reason: "signed-out" | "offline") {
    super(reason);
  }
}

async function ask<T>(path: string, body: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      // Without a sign-in, Cloudflare Access answers with a redirect to its login page.
      redirect: "manual",
    });
  } catch {
    throw new ServerProblem("offline");
  }
  if (response.type === "opaqueredirect" || response.status === 401 || response.status === 403) {
    throw new ServerProblem("signed-out");
  }
  if (!response.ok) throw new ServerProblem("offline");
  return response.json();
}

/** What the library asks of the server. The demo answers in its place. */
export interface Server {
  readLink(link: string): Promise<ReadResult | ReadFailure>;
  syncList(request: SyncRequest): Promise<SyncResponse>;
}

export const server: Server = {
  readLink: (link) => ask("/owner/api/read", { link }),
  syncList: (request) => ask("/owner/api/sync", request),
};
