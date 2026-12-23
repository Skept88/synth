import type { PublicLink, ReadFailure, ReadResult, SyncRequest, SyncResponse } from "../../shared/types";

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

export const readLink = (link: string) => ask<ReadResult | ReadFailure>("/owner/api/read", { link });

export const syncList = (request: SyncRequest) => ask<SyncResponse>("/owner/api/sync", request);

export async function publicLinks(): Promise<PublicLink[]> {
  const response = await fetch("/api/links");
  if (!response.ok) throw new ServerProblem("offline");
  return ((await response.json()) as { links: PublicLink[] }).links;
}
