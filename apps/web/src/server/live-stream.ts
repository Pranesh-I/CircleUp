import "server-only";
import { WebSocket } from "ws";
import { ApiError, toApiError } from "@/lib/api/errors";
import type { LiveMessage } from "@/lib/live-feed";
import { config } from "./config";
import { usableTokens } from "./gateway";
import { logFailure } from "./log";
import { sessions } from "./session";
import type { Session, Tokens } from "./session-store";

/** The session, the token and the gateway's connection are checked, and the browser is told that all is well, this often. */
const CHECK_MS = 500;
/** A connection to the gateway that does not answer for this long is dead. Location itself may take 3 of the 5 seconds. */
const SILENCE_MS = 1_500;
const CONNECT_MS = 5_000;
/** Open maps of one session. Browsers allow six connections to a site without HTTP/2, and other requests need some too. */
export const MAXIMUM_STREAMS = 3;
/** Messages that a slow browser has not taken yet. */
const MAXIMUM_WAITING = 40;

type End = (reason: string) => void;
const shared = globalThis as typeof globalThis & { circleupStreams?: Map<string, End[]> };
const open: Map<string, End[]> = (shared.circleupStreams ??= new Map());

/** The oldest one makes room: its page then says that the map is open elsewhere. */
function register(sessionId: string, end: End): void {
  const mine = [...(open.get(sessionId) ?? []), end];
  open.set(sessionId, mine);
  if (mine.length > MAXIMUM_STREAMS) mine[0]!("REPLACED");
}

function unregister(sessionId: string, end: End): void {
  const rest = (open.get(sessionId) ?? []).filter((one) => one !== end);
  if (rest.length) open.set(sessionId, rest);
  else open.delete(sessionId);
}

/**
 * Live positions of one group for one signed-in person, as server-sent events. The access token stays here.
 *
 * It ends with the web session, at the latest when the access token that opened it expires, and as soon as the
 * gateway ends it. A refreshed token never extends it: the browser has to ask again. It does not count as activity.
 * Nothing here logs a position, an account or a group.
 */
export function liveStream(session: Session, groupId: string, left: AbortSignal): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let end: End = () => undefined;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      let ended = false;
      let socket: WebSocket | undefined;
      let answered = 0;
      let tokens: Tokens | undefined;

      const send = (message: LiveMessage) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(message)}\n\n`));
      end = (reason) => {
        if (ended) return;
        ended = true;
        clearInterval(timer);
        unregister(session.id, end);
        left.removeEventListener("abort", leave);
        socket?.terminate();
        try {
          send({ closed: reason });
          controller.close();
        } catch {
          // The browser has gone.
        }
      };
      const leave = () => end("LEFT");

      const check = async () => {
        // Looking at the session must not keep it alive.
        const current = await sessions().peek(session.id);
        if (ended) return;
        if (!current) return end("SESSION_EXPIRED");
        if (!tokens || !answered) return; // Still connecting, which has its own limit.
        const now = Date.now();
        if (now >= tokens.expiresAt) return end("RENEW");
        if (now - answered > SILENCE_MS || (controller.desiredSize ?? 0) < -MAXIMUM_WAITING) return end("UNAVAILABLE");
        socket!.ping();
        send({ alive: true });
      };
      const timer = setInterval(() => { check().catch(() => end("UNAVAILABLE")); }, CHECK_MS);

      const connect = async (rejected?: string) => {
        tokens = await usableTokens(session.id, rejected);
        if (ended) return;
        const { accessToken } = tokens;
        const url = `${config().gatewayUrl.replace(/^http/, "ws")}/v1/groups/${encodeURIComponent(groupId)}/location/live/stream`;
        const connection = new WebSocket(url, {
          headers: { Authorization: `Bearer ${accessToken}` }, handshakeTimeout: CONNECT_MS, maxPayload: 16_384, perMessageDeflate: false,
        });
        socket = connection;
        connection.on("open", () => { answered = Date.now(); if (!ended) send({ alive: true }); });
        connection.on("pong", () => { answered = Date.now(); });
        connection.on("message", (data) => { if (!ended) receive(String(data)); });
        connection.on("close", () => { if (socket === connection) end("UNAVAILABLE"); });
        connection.on("error", (error: NodeJS.ErrnoException) => {
          if (ended || socket !== connection) return;
          logFailure("live_stream_failed", { code: error.code });
          end("UNAVAILABLE");
        });
        connection.on("unexpected-response", (request, response) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => { if (chunks.length < 16) chunks.push(chunk); });
          response.on("error", () => end("UNAVAILABLE"));
          response.on("end", () => {
            request.destroy();
            if (response.statusCode === 401 && !rejected) {
              socket = undefined;
              connect(accessToken).catch(refuse);
              return;
            }
            let body: unknown;
            try {
              body = JSON.parse(Buffer.concat(chunks).toString());
            } catch {
              body = undefined;
            }
            refuse(response.statusCode === 401 ? new ApiError(401, "SESSION_EXPIRED", "") : toApiError(response.statusCode ?? 502, body));
          });
        });
      };

      /** Only what the page needs, whatever else the frame contains. */
      const receive = (text: string) => {
        let frame: { updated?: LiveMessage["updated"]; endedSessionId?: string; error?: { reason?: string } };
        try {
          frame = JSON.parse(text) as typeof frame;
        } catch {
          return end("UNAVAILABLE");
        }
        if (frame.updated) {
          const { accountId, sessionId, position, expireTime } = frame.updated;
          send({ updated: { accountId, sessionId, position, expireTime } });
        } else if (frame.endedSessionId) {
          send({ ended: frame.endedSessionId });
        } else if (frame.error) {
          end(frame.error.reason ?? "UNAVAILABLE");
        }
      };
      const refuse = (error: unknown) => end(error instanceof ApiError ? error.reason : "UNAVAILABLE");

      register(session.id, end);
      if (left.aborted) return leave();
      left.addEventListener("abort", leave);
      connect().catch(refuse);
    },
    cancel() { end("LEFT"); },
  }, { highWaterMark: 1 });
}
