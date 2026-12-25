import { randomBytes } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";
import {
  AddTrackRequest, Codec, DisconnectReason, JoinRequest, JoinResponse, LeaveRequest, LeaveRequest_Action, MediaSectionsRequirement, ParticipantInfo,
  ParticipantInfo_State, ParticipantPermission, ParticipantUpdate, ReconnectResponse, Room, ServerInfo, SessionDescription, SignalRequest, SignalResponse, SpeakerInfo,
  SpeakersChanged, TrackInfo, TrackPublishedResponse, TrackSource, TrackType, WrappedJoinRequest, WrappedJoinRequest_Compression,
} from "@livekit/protocol";
import { type Browser, chromium, type Page } from "@playwright/test";
import { type WebSocket, WebSocketServer } from "ws";
import { checkedToken, TOKEN_START } from "./jwt.ts";

interface Pass { room: string; identity: string; hasVideo: boolean; expires: number }
interface Guest { room: string; info: ParticipantInfo; socket?: WebSocket; peer?: string; work: Promise<unknown>; gone?: ReturnType<typeof setTimeout> }
type Message = NonNullable<SignalResponse["message"]>;

/** Like LiveKit, accept a new token of the same seat for this long after the connection broke. */
const RETURN_MS = 10_000;

/**
 * LiveKit as a browser sees it: the signalling of /rtc/v1 and one real WebRTC connection per person. A hidden Chromium receives everybody's
 * sound and pictures and passes them on. It knows nothing about networks between computers, TURN, or quality.
 */
export class FakeLiveKit {
  origin = "";
  /** What reached the server, without the tokens. */
  readonly requests: { kind: "socket" | "web"; path: string; origin: string; hasToken: boolean }[] = [];
  readonly #passes = new Map<string, Pass>();
  readonly #guests = new Map<string, Guest>();
  readonly #closed = new Set<string>();
  readonly #refused = new Set<string>();
  readonly #sockets = new WebSocketServer({ noServer: true });
  #server?: http.Server;
  #browser?: Promise<Browser>;
  #media?: Promise<Page>;
  #next = 0;

  async start(port = 0): Promise<this> {
    this.#server = http.createServer((request, response) => {
      this.#note("web", request);
      response.writeHead(200, { "access-control-allow-origin": "*" }).end("success");
    });
    this.#server.on("upgrade", (request, socket, head) => {
      const url = this.#note("socket", request);
      const pass = this.#passes.get(url.searchParams.get("access_token") ?? "");
      if (url.pathname !== "/rtc/v1" || !pass || pass.expires < Date.now() || this.#closed.has(pass.room) || this.#refused.has(accountOf(pass.identity))) {
        return void socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      }
      const wrapped = WrappedJoinRequest.fromBinary(Buffer.from(url.searchParams.get("join_request")!, "base64url"));
      const bytes = wrapped.compression === WrappedJoinRequest_Compression.GZIP ? gunzipSync(wrapped.joinRequest) : wrapped.joinRequest;
      const join = JoinRequest.fromBinary(new Uint8Array(bytes));
      this.#sockets.handleUpgrade(request, socket, head, (opened) => {
        this.#welcome(opened, pass, join).catch((error: unknown) => { console.error("fake LiveKit:", error); opened.terminate(); });
      });
    });
    await new Promise<void>((resolve) => this.#server!.listen(port, "127.0.0.1", resolve));
    this.origin = `ws://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    for (const { socket, gone } of this.#guests.values()) { clearTimeout(gone); socket?.terminate(); }
    this.#server?.closeAllConnections();
    await new Promise((resolve) => this.#server?.close(resolve));
    await (await this.#browser)?.close();
  }

  /** A token for one seat: the header of a real one, then invented content and signature. */
  admit(room: string, identity: string, hasVideo: boolean): { accessToken: string; expireTime: string } {
    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const accessToken = checkedToken([header, randomBytes(48).toString("base64url"), randomBytes(32).toString("base64url")].join("."));
    const expires = Date.now() + 30_000;
    this.#passes.set(accessToken, { room, identity, hasVideo, expires });
    return { accessToken, expireTime: new Date(expires).toISOString() };
  }

  remove(room: string, identity: string, reason = DisconnectReason.PARTICIPANT_REMOVED): void {
    for (const [token, pass] of this.#passes) if (pass.identity === identity) this.#passes.delete(token);
    const guest = this.#guests.get(identity);
    if (guest?.room === room) this.#dismiss(guest, reason);
  }

  close(room: string): void {
    this.#closed.add(room);
    for (const guest of this.#in(room)) this.#dismiss(guest, DisconnectReason.ROOM_DELETED);
  }

  /** Somebody without a browser. */
  seat(room: string, identity: string): void {
    this.#enter({ room, info: this.#person(identity, false), work: Promise.resolve() });
  }

  /** While refused, this account cannot connect. */
  refuse(accountId: string, isRefused: boolean): void {
    if (isRefused) this.#refused.add(accountId);
    else this.#refused.delete(accountId);
  }

  /** As after a network failure. */
  drop(accountId: string): void {
    for (const guest of this.#guests.values()) if (accountOf(guest.info.identity) === accountId) guest.socket?.terminate();
  }

  fail(accountId: string): void {
    for (const guest of this.#guests.values()) if (accountOf(guest.info.identity) === accountId) this.#dismiss(guest, DisconnectReason.SERVER_SHUTDOWN);
  }

  speak(accountId: string, active: boolean): void {
    const guest = [...this.#guests.values()].find((one) => accountOf(one.info.identity) === accountId)!;
    this.#tell(guest.room, { case: "speakersChanged", value: new SpeakersChanged({ speakers: [new SpeakerInfo({ sid: guest.info.sid, active, level: active ? 0.8 : 0 })] }) });
  }

  #note(kind: "socket" | "web", request: http.IncomingMessage): URL {
    const url = new URL(request.url!, this.origin);
    const text = request.url! + JSON.stringify(request.headers);
    this.requests.push({ kind, path: url.pathname, origin: request.headers.origin ?? "", hasToken: text.includes(TOKEN_START) });
    return url;
  }

  #in(room: string): Guest[] {
    return [...this.#guests.values()].filter((guest) => guest.room === room);
  }

  #person(identity: string, hasVideo: boolean): ParticipantInfo {
    this.#next += 1;
    const permission = new ParticipantPermission({ canSubscribe: true, canPublish: true, canPublishData: false, canPublishSources: hasVideo ? [TrackSource.MICROPHONE, TrackSource.CAMERA] : [TrackSource.MICROPHONE] });
    return new ParticipantInfo({ sid: `PA_${this.#next}`, identity, permission, state: ParticipantInfo_State.ACTIVE, joinedAt: BigInt(Math.floor(Date.now() / 1000)) });
  }

  #enter(guest: Guest): void {
    this.#guests.set(guest.info.identity, guest);
    this.#tell(guest.room, { case: "update", value: new ParticipantUpdate({ participants: [guest.info] }) }, guest);
  }

  #send(guest: Guest, message: Message): void {
    if (guest.socket?.readyState === 1) guest.socket.send(new SignalResponse({ message } as Partial<SignalResponse>).toBinary());
  }

  #tell(room: string, message: Message, except?: Guest): void {
    for (const guest of this.#in(room)) if (guest !== except) this.#send(guest, message);
  }

  #dismiss(guest: Guest, reason?: DisconnectReason): void {
    if (this.#guests.get(guest.info.identity) !== guest) return;
    clearTimeout(guest.gone);
    this.#guests.delete(guest.info.identity);
    if (reason !== undefined) this.#send(guest, { case: "leave", value: new LeaveRequest({ reason, action: LeaveRequest_Action.DISCONNECT }) });
    guest.info.state = ParticipantInfo_State.DISCONNECTED;
    this.#tell(guest.room, { case: "update", value: new ParticipantUpdate({ participants: [guest.info] }) });
    if (guest.peer) void this.#mediaPage().then((page) => page.evaluate((peer) => window.media.drop(peer), guest.peer!));
  }

  async #welcome(socket: WebSocket, { room, identity, hasVideo }: Pass, join: JoinRequest): Promise<void> {
    const before = this.#guests.get(identity);
    if (join.reconnect && before) {
      clearTimeout(before.gone);
      before.socket = socket;
      this.#listen(before);
      this.#send(before, { case: "reconnect", value: new ReconnectResponse({}) });
      return;
    }
    if (before) this.#dismiss(before, DisconnectReason.DUPLICATE_IDENTITY);
    const guest: Guest = { room, info: this.#person(identity, hasVideo), socket, peer: `peer-${this.#next}`, work: Promise.resolve() };
    const others = this.#in(room).map((one) => one.info);
    this.#enter(guest);
    this.#listen(guest);
    this.#send(guest, {
      case: "join",
      value: new JoinResponse({
        room: new Room({ sid: `RM_${room}`, name: room }), participant: guest.info, otherParticipants: others, serverVersion: "1.14.1",
        serverInfo: new ServerInfo({ version: "1.14.1", protocol: 16 }), pingInterval: 5, pingTimeout: 15, subscriberPrimary: false,
        enabledPublishCodecs: [new Codec({ mime: "video/VP8" }), new Codec({ mime: "audio/opus" }), new Codec({ mime: "audio/red" })],
      }),
    });
    // LiveKit sends newer tokens for a later reconnection.
    this.#send(guest, { case: "refreshToken", value: this.admit(room, identity, hasVideo).accessToken });
    for (const request of join.addTrackRequests) this.#add(guest, request);
    if (join.publisherOffer) await this.#answer(guest, join.publisherOffer);
    this.#require(guest);
  }

  #listen(guest: Guest): void {
    const { socket } = guest;
    socket!.on("error", () => undefined);
    socket!.on("message", (data) => {
      const { message } = SignalRequest.fromBinary(new Uint8Array(data as Buffer));
      if (message.case === "offer") void this.#answer(guest, message.value).catch((error: unknown) => { if (this.#guests.has(guest.info.identity)) console.error("fake LiveKit:", error); });
      else if (message.case === "addTrack") this.#add(guest, message.value);
      else if (message.case === "leave") this.#dismiss(guest);
      else if (message.case === "ping" || message.case === "pingReq") this.#send(guest, { case: "pong", value: BigInt(Date.now()) });
      else if (message.case === "trickle") void this.#mediaPage().then((page) => page.evaluate(([peer, candidate]) => window.media.candidate(peer!, candidate!), [guest.peer!, (message.value as { candidateInit: string }).candidateInit]));
      else if (message.case === "mute") {
        const track = guest.info.tracks.find((one) => one.sid === message.value.sid);
        if (track) track.muted = message.value.muted;
        this.#tell(guest.room, { case: "update", value: new ParticipantUpdate({ participants: [guest.info] }) }, guest);
      }
    });
    socket!.on("close", () => {
      if (guest.socket === socket) guest.gone = setTimeout(() => this.#dismiss(guest), RETURN_MS);
    });
  }

  #add(guest: Guest, request: AddTrackRequest): void {
    this.#next += 1;
    const track = new TrackInfo({ sid: `TR_${this.#next}`, type: request.type, name: request.name, muted: request.muted, source: request.source, width: request.width, height: request.height, mimeType: request.type === TrackType.AUDIO ? "audio/opus" : "video/VP8" });
    guest.info.tracks.push(track);
    this.#cids.set(track.sid, request.cid);
    this.#send(guest, { case: "trackPublished", value: new TrackPublishedResponse({ cid: request.cid, track }) });
  }
  readonly #cids = new Map<string, string>();

  /** One after another for each person. */
  #answer(guest: Guest, offer: SessionDescription): Promise<void> {
    const work = guest.work.then(async () => {
      const page = await this.#mediaPage();
      const own = guest.info.tracks.map((track) => ({ sid: track.sid, cid: this.#cids.get(track.sid)! }));
      const wanted = this.#in(guest.room).filter((one) => one !== guest).flatMap((one) => one.info.tracks).map((track) => track.sid);
      const { sdp, tracks, added } = await page.evaluate((all) => window.media.answer(...all), [guest.peer!, offer.sdp, own, wanted] as [string, string, { sid: string; cid: string }[], string[]]);
      // LiveKit names a stream after the person and the track.
      const owner = new Map(this.#in(guest.room).flatMap(({ info }) => info.tracks.map((track) => [track.sid, info.sid])));
      const named = sdp.split(/^(?=m=)/m).map((section) => {
        const sid = tracks[/^a=mid:(\S+)/m.exec(section)?.[1] ?? ""];
        return sid ? section.replace(/^(a=msid:)\S+/m, `$1${owner.get(sid)}|${sid}`) : section;
      }).join("");
      this.#send(guest, { case: "answer", value: new SessionDescription({ type: "answer", sdp: named, id: offer.id, midToTrackId: tracks }) });
      if (!added) return;
      // Its sound or picture is here now: the others are told, and make room for it.
      this.#tell(guest.room, { case: "update", value: new ParticipantUpdate({ participants: [guest.info] }) }, guest);
      for (const other of this.#in(guest.room)) if (other !== guest) this.#require(other);
    });
    guest.work = work.catch(() => undefined);
    return work;
  }

  #require(guest: Guest): void {
    const tracks = this.#in(guest.room).filter((one) => one !== guest).flatMap((one) => one.info.tracks);
    const count = (type: TrackType) => tracks.filter((track) => track.type === type).length;
    void this.#mediaPage().then((page) => page.evaluate((peer) => window.media.slots(peer), guest.peer ?? "")).then((slots) => {
      const [numAudios, numVideos] = [Math.max(0, count(TrackType.AUDIO) - slots.audio), Math.max(0, count(TrackType.VIDEO) - slots.video)];
      if (tracks.length > 0 && guest.peer) this.#send(guest, { case: "mediaSectionsRequirement", value: new MediaSectionsRequirement({ numAudios, numVideos }) });
    }).catch(() => undefined);
  }

  #mediaPage(): Promise<Page> {
    this.#browser ??= chromium.launch({ args: ["--disable-features=WebRtcHideLocalIpsWithMdns", "--allow-loopback-in-peer-connection", "--autoplay-policy=no-user-gesture-required"] });
    this.#media ??= this.#browser.then(async (browser) => {
      const page = await browser.newPage();
      await page.evaluate(mediaServer);
      return page;
    });
    return this.#media;
  }
}

const accountOf = (identity: string) => identity.slice(0, identity.lastIndexOf("_"));

declare global {
  interface Window {
    media: {
      answer: (peer: string, sdp: string, own: { sid: string; cid: string }[], wanted: string[]) => Promise<{ sdp: string; tracks: Record<string, string>; added: boolean }>;
      candidate: (peer: string, candidate: string) => Promise<void>;
      slots: (peer: string) => { audio: number; video: number };
      drop: (peer: string) => void;
    };
  }
}

/** Runs in the hidden browser. */
function mediaServer(): void {
  interface Peer { connection: RTCPeerConnection; sends: Map<RTCRtpTransceiver, string>; waiting: string[] }
  const peers = new Map<string, Peer>();
  const received = new Map<string, MediaStreamTrack>();
  const peerOf = (id: string): Peer => {
    let peer = peers.get(id);
    if (!peer) peers.set(id, (peer = { connection: new RTCPeerConnection(), sends: new Map(), waiting: [] }));
    return peer;
  };
  window.media = {
    async answer(id, sdp, own, wanted) {
      const { connection, sends, waiting } = peerOf(id);
      await connection.setRemoteDescription({ type: "offer", sdp });
      for (const candidate of waiting.splice(0)) await connection.addIceCandidate(JSON.parse(candidate) as RTCIceCandidateInit);
      let added = false;
      // Which section carries which of the person's own tracks.
      const sections = sdp.split(/^(?=m=)/m).slice(1);
      const cidOf = new Map(sections.map((text) => [/^a=mid:(\S+)/m.exec(text)?.[1], /^a=msid:\S+ (\S+)/m.exec(text)?.[1]]));
      const isSent = new Map(sections.map((text) => [/^a=mid:(\S+)/m.exec(text)?.[1], /^a=(sendrecv|sendonly)/m.test(text)]));
      const tracks: Record<string, string> = {};
      const free: RTCRtpTransceiver[] = [];
      for (const one of connection.getTransceivers()) {
        if (one.currentDirection === "stopped" || one.mid === null) continue;
        if (isSent.get(one.mid!)) {
          const track = own.find((o) => o.cid === cidOf.get(one.mid!));
          if (track && !received.has(track.sid)) {
            received.set(track.sid, one.receiver.track);
            added = true;
            // Chromium passes on only the sound that something plays.
            if (one.receiver.track.kind === "audio") void Object.assign(new Audio(), { muted: true, srcObject: new MediaStream([one.receiver.track]) }).play();
          }
          one.direction = "recvonly";
        } else if (sends.has(one) && wanted.includes(sends.get(one)!)) {
          tracks[one.mid!] = sends.get(one)!;
        } else {
          sends.delete(one);
          free.push(one);
        }
      }
      for (const sid of wanted) {
        const track = received.get(sid);
        if (!track || [...sends.values()].includes(sid)) continue;
        const index = free.findIndex((one) => one.receiver.track.kind === track.kind);
        if (index < 0) continue;
        const [slot] = free.splice(index, 1);
        slot!.direction = "sendonly";
        slot!.sender.setStreams(new MediaStream());
        await slot!.sender.replaceTrack(track);
        sends.set(slot!, sid);
        tracks[slot!.mid!] = sid;
      }
      for (const one of free) { one.direction = "inactive"; await one.sender.replaceTrack(null); }
      await connection.setLocalDescription(await connection.createAnswer());
      if (connection.iceGatheringState !== "complete") {
        await new Promise<void>((resolve) => {
          connection.addEventListener("icegatheringstatechange", () => { if (connection.iceGatheringState === "complete") resolve(); });
          setTimeout(resolve, 2_000);
        });
      }
      return { sdp: connection.localDescription!.sdp, tracks, added };
    },
    async candidate(id, candidate) {
      const { connection, waiting } = peerOf(id);
      if (connection.remoteDescription) await connection.addIceCandidate(JSON.parse(candidate) as RTCIceCandidateInit).catch(() => undefined);
      else waiting.push(candidate);
    },
    slots(id) {
      const kinds = peerOf(id).connection.getTransceivers().filter((one) => one.currentDirection !== "stopped" && one.direction !== "recvonly").map((one) => one.receiver.track.kind);
      return { audio: kinds.filter((kind) => kind === "audio").length, video: kinds.filter((kind) => kind === "video").length };
    },
    drop(id) {
      peers.get(id)?.connection.close();
      peers.delete(id);
    },
  };
}
