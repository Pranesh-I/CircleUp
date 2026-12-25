import "server-only";
import { randomBytes } from "node:crypto";

export interface Tokens {
  accessToken: string;
  refreshToken?: string;
  /** Epoch milliseconds. */
  expiresAt: number;
}

export interface Session {
  /** The cookie value: random and meaningless outside this store. */
  id: string;
  csrfToken: string;
  tokens: Tokens;
}

/**
 * Sessions and their tokens, held on the server (ADR register: "web/admin BFF holds tokens
 * server-side"). Asynchronous so that a shared store can replace the one below.
 */
export interface SessionStore {
  create(tokens: Tokens): Promise<Session>;
  /** Undefined when unknown, idle too long or past its maximum age. Counts as activity. */
  get(id: string): Promise<Session | undefined>;
  /** Like get, but does not count as activity: for what a page does by itself. */
  peek(id: string): Promise<Session | undefined>;
  /** False when the session ended meanwhile; it must not come back. */
  setTokens(id: string, tokens: Tokens): Promise<boolean>;
  delete(id: string): Promise<void>;
}

interface Entry {
  session: Session;
  created: number;
  seen: number;
}

/** For a single process: sessions end when it restarts, and a second instance cannot see them. */
export class MemorySessionStore implements SessionStore {
  readonly #entries = new Map<string, Entry>();
  readonly #limits: { idleMs: number; maxMs: number; capacity: number };

  constructor(limits: { idleMs: number; maxMs: number; capacity?: number }) {
    this.#limits = { capacity: 10_000, ...limits };
  }

  async create(tokens: Tokens): Promise<Session> {
    this.#makeRoom();
    const session = { id: randomBytes(32).toString("base64url"), csrfToken: randomBytes(32).toString("base64url"), tokens };
    const now = Date.now();
    this.#entries.set(session.id, { session, created: now, seen: now });
    return session;
  }

  async get(id: string): Promise<Session | undefined> {
    const entry = this.#live(id);
    if (!entry) return undefined;
    entry.seen = Date.now();
    // Re-insert, so that the map stays ordered from least to most recently used.
    this.#entries.delete(id);
    this.#entries.set(id, entry);
    return entry.session;
  }

  async peek(id: string): Promise<Session | undefined> {
    return this.#live(id)?.session;
  }

  async setTokens(id: string, tokens: Tokens): Promise<boolean> {
    const entry = this.#live(id);
    if (!entry) return false;
    entry.session = { ...entry.session, tokens };
    return true;
  }

  async delete(id: string): Promise<void> {
    this.#entries.delete(id);
  }

  #live(id: string): Entry | undefined {
    const entry = this.#entries.get(id);
    if (entry && this.#expired(entry)) {
      this.#entries.delete(id);
      return undefined;
    }
    return entry;
  }

  #expired(entry: Entry): boolean {
    const now = Date.now();
    return now - entry.seen >= this.#limits.idleMs || now - entry.created >= this.#limits.maxMs;
  }

  #makeRoom(): void {
    if (this.#entries.size < this.#limits.capacity) return;
    for (const [id, entry] of this.#entries) if (this.#expired(entry)) this.#entries.delete(id);
    for (const id of this.#entries.keys()) {
      if (this.#entries.size < this.#limits.capacity) break;
      this.#entries.delete(id);
    }
  }
}
