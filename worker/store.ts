import { DurableObject } from "cloudflare:workers";
import { ReadError } from "../shared/errors";
import type { ListChange, PublicLink, ReadFailure, ReadResult, SyncRequest, SyncResponse } from "../shared/types";
import type { Env } from "./env";
import { readLink } from "./reader/read-link";

/**
 * Holds the owner's list, and reads links. Reading happens here because a Durable Object may use
 * 30 seconds of computing time per request on the free plan, where a plain Worker gets 10 milliseconds.
 */
export class SynthStore extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, updated_at INTEGER NOT NULL, revision INTEGER NOT NULL, data TEXT NOT NULL)",
    );
  }

  async read(link: string): Promise<ReadResult | ReadFailure> {
    try {
      return await readLink(link);
    } catch (error) {
      if (error instanceof ReadError) return { type: "error", code: error.code, message: error.message };
      console.error("Reading a link failed", error);
      return { type: "error", code: "unreachable", message: "Something went wrong while reading that link. Try again." };
    }
  }

  /** Takes in one device's changes and answers with what that device hasn't seen yet. */
  async sync({ since, changes }: SyncRequest): Promise<SyncResponse> {
    const { sql } = this.ctx.storage;
    let revision = Number(sql.exec("SELECT COALESCE(MAX(revision), 0) AS revision FROM items").one().revision);
    this.ctx.storage.transactionSync(() => {
      for (const change of changes) {
        sql.exec(
          `INSERT INTO items (id, updated_at, revision, data) VALUES (?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at, revision = excluded.revision, data = excluded.data
           WHERE excluded.updated_at > items.updated_at`,
          change.id,
          change.updatedAt,
          ++revision,
          JSON.stringify(change),
        );
      }
    });
    const rows = sql.exec("SELECT data, revision FROM items WHERE revision > ? ORDER BY revision", since).toArray();
    return {
      revision: Math.max(since, ...rows.map((row) => Number(row.revision))),
      changes: rows.map((row) => JSON.parse(String(row.data)) as ListChange),
    };
  }

  /** The list as visitors may see it. Pasted text has no link and stays private. */
  async publicLinks(): Promise<PublicLink[]> {
    return this.ctx.storage.sql
      .exec("SELECT data FROM items")
      .toArray()
      .map((row) => JSON.parse(String(row.data)) as ListChange)
      .flatMap((item) => ("removed" in item || !item.link ? [] : [{ ...item, link: item.link }]))
      .sort((a, b) => a.order - b.order)
      .map(({ id, link, media }) => ({ id, link, title: media.title, source: media.source, type: media.type }));
  }
}
