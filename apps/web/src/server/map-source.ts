import "server-only";
import { ApiError } from "@/lib/api/errors";
import { FONT, MAXIMUM_ZOOM } from "@/lib/map-style";
import { config } from "./config";
import { logFailure } from "./log";

const TIMEOUT_MS = 5_000;
const MAXIMUM_BYTES = 2_000_000;
/** The tiles in memory, for everybody, without who asked. Together at most a few dozen megabytes. */
const KEPT = { entries: 400, bytes: 32_000_000, ms: 3_600_000 };
/** Quick movement needs about 40 a second for a moment. Copying a region needs far more. */
const PER_SESSION = { requests: 600, ms: 60_000 };
const MAXIMUM_AT_ONCE = 32;
/** A connection that fails at once often works a moment later. */
const RETRY_AFTER_MS = [300, 1_000];

type Bytes = Uint8Array<ArrayBuffer>;
interface Kept { bytes: Bytes; until: number }
class Source {
  readonly kept = new Map<string, Kept>();
  readonly loading = new Map<string, Promise<Bytes>>();
  readonly used = new Map<string, { since: number; requests: number }>();
  size = 0;
  /** The provider publishes the world anew each week, under another path. */
  tiles?: { path: string; until: number };
}
const shared = globalThis as typeof globalThis & { circleupMap?: Source };
const source = (shared.circleupMap ??= new Source());

const unavailable = () => new ApiError(503, "UNAVAILABLE", "The map is unavailable");
const notFound = () => new ApiError(404, "NOT_FOUND", "No such part of the map");

/** So that nobody copies the map through us. */
export function countRequest(sessionId: string): void {
  const now = Date.now();
  let mine = source.used.get(sessionId);
  if (!mine || now - mine.since > PER_SESSION.ms) {
    if (source.used.size > 5_000) for (const [id, { since }] of source.used) if (now - since > PER_SESSION.ms) source.used.delete(id);
    source.used.set(sessionId, (mine = { since: now, requests: 0 }));
  }
  if ((mine.requests += 1) > PER_SESSION.requests) throw new ApiError(429, "RESOURCE_EXHAUSTED", "Too many map requests");
}

const codeOf = (error: unknown) => ((error as Error).cause as { code?: string } | undefined)?.code;

/** Again only if no connection came about. An answer counts, also a bad one, and all attempts share the time. */
async function connect(url: string, signal: AbortSignal): Promise<Response> {
  for (const delay of [...RETRY_AFTER_MS, undefined]) {
    try {
      return await fetch(url, { headers: { "User-Agent": "CircleUp-Web" }, credentials: "omit", redirect: "error", cache: "no-store", signal });
    } catch (error) {
      if (delay === undefined || signal.aborted || !codeOf(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw new Error("unreachable");
}

/** One request to the configured provider. It learns which part of the map, and nothing about who looks at it. */
async function fetchPart(path: string): Promise<Bytes> {
  const { mapOrigin } = config();
  if (!mapOrigin) throw notFound();
  if (source.loading.size >= MAXIMUM_AT_ONCE * 4) throw unavailable();
  try {
    const response = await connect(mapOrigin + path, AbortSignal.timeout(TIMEOUT_MS));
    if (response.status === 404 || response.status === 204) {
      await response.body?.cancel();
      throw notFound();
    }
    if (!response.ok || !response.body) throw new Error("unusable answer");
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength; // After decompression.
      if (size > MAXIMUM_BYTES) throw new Error("too large");
      chunks.push(chunk);
    }
    return new Uint8Array(Buffer.concat(chunks));
  } catch (error) {
    if (error instanceof ApiError) throw error;
    // Without the path: it says where somebody is looking.
    logFailure("map_unavailable", { name: (error as Error).name, code: codeOf(error) });
    throw unavailable();
  }
}

async function part(path: string): Promise<Bytes> {
  const found = source.kept.get(path);
  if (found && found.until > Date.now()) {
    source.kept.delete(path); // To the end: the least used goes first.
    source.kept.set(path, found);
    return found.bytes;
  }
  let loading = source.loading.get(path);
  if (!loading) {
    loading = fetchPart(path).then((bytes) => {
      keep(path, bytes);
      return bytes;
    }).catch((error: unknown) => {
      // An old part of the map is better than none.
      if (found && error instanceof ApiError && error.status === 503) return found.bytes;
      throw error;
    }).finally(() => source.loading.delete(path));
    source.loading.set(path, loading);
  }
  return loading;
}

function keep(path: string, bytes: Bytes): void {
  forget(path);
  source.kept.set(path, { bytes, until: Date.now() + KEPT.ms });
  source.size += bytes.length;
  for (const oldest of source.kept.keys()) {
    if (source.kept.size <= KEPT.entries && source.size <= KEPT.bytes) break;
    forget(oldest);
  }
}

function forget(path: string): void {
  source.size -= source.kept.get(path)?.bytes.length ?? 0;
  source.kept.delete(path);
}

/** Where the current tiles are. Only the path is taken from the answer, so it cannot lead anywhere else. */
async function tilesPath(): Promise<string> {
  if (source.tiles && source.tiles.until > Date.now()) return source.tiles.path;
  let template: unknown;
  try {
    template = (JSON.parse(new TextDecoder().decode(await fetchPart("/planet"))) as { tiles?: unknown[] }).tiles?.[0];
  } catch (error) {
    if (error instanceof ApiError) throw unavailable();
    template = undefined;
  }
  const path = typeof template === "string" ? /^https?:\/\/[^/]+(\/planet\/[\w-]{1,64})\/\{z\}\/\{x\}\/\{y\}\.pbf$/.exec(template)?.[1] : undefined;
  if (!path) {
    logFailure("map_unavailable", { name: "UnknownTileAddress" });
    throw unavailable();
  }
  source.tiles = { path, until: Date.now() + KEPT.ms };
  return path;
}

const whole = (text: string) => (/^(0|[1-9]\d{0,5})$/.test(text) ? Number(text) : NaN);

export async function mapTile(z: string, x: string, y: string): Promise<Bytes> {
  const [zoom, column, row] = [whole(z), whole(x), whole(y)];
  if (!(zoom <= MAXIMUM_ZOOM && column < 2 ** zoom && row < 2 ** zoom)) throw notFound();
  return part(`${await tilesPath()}/${zoom}/${column}/${row}.pbf`);
}

/** Letters for the names on the map, in blocks of 256. */
export async function mapFont(stack: string, range: string): Promise<Bytes> {
  const from = whole(/^(\d{1,5})-\d{1,5}$/.exec(range)?.[1] ?? "");
  if (stack !== FONT || !(from % 256 === 0 && from < 65_536) || range !== `${from}-${from + 255}`) throw notFound();
  return part(`/fonts/${encodeURIComponent(FONT)}/${range}.pbf`);
}
