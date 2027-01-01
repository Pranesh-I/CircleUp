import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { type WebSocket, WebSocketServer } from "ws";
import type { components } from "../../src/lib/api/schema.ts";
import { FakeCalendar } from "./calendar.ts";
import { FakeCalls } from "./calls.ts";
import { checkResponse, match, requestProblems } from "./contract.ts";
import { FakeLedger } from "./ledger.ts";
import type { FakeLiveKit } from "./livekit.ts";
import type { FakeOidc } from "./oidc.ts";
import { FakePlaces } from "./places.ts";
import { landscape } from "./png.ts";
import { FakePolls } from "./polls.ts";
import { invalid, Refusal } from "./refusal.ts";
import type { FakeStorage } from "./storage.ts";

type Schemas = components["schemas"];
type Body = Record<string, string | undefined>;
interface Invitation { value: Schemas["Invitation"]; token: string; address?: string }
interface Group { value: Schemas["Group"]; members: Schemas["Member"][]; former: Set<string>; invitations: Invitation[]; album: Album; ledger: FakeLedger; calendar: FakeCalendar; places: FakePlaces; calls: FakeCalls; chat: Schemas["ChatMessage"][]; read: Map<string, number>; polls: FakePolls; folders: Schemas["Folder"][] }
interface Upload { folderId: string; accountId: string; contentType: string; byteSize: number; caption: string; state: "pending" | "completed" | "rejected" | "aborted" }
interface Album { photos: Schemas["Photo"][]; uploads: Map<string, Upload>; limit: number; thumbnailsHeld: boolean }
interface Failure { status: number; reason: string; message?: string; afterCommit?: boolean }
interface Call { key?: string; account?: Schemas["Account"]; username: string; path: Record<string, string>; query: URLSearchParams; body: Body }

const HOUR = 3_600_000;
const later = (ms: number) => new Date(Date.now() + ms).toISOString();

/**
 * The gateway, Identity, Group, Media, Expense, Event, Location and Call as far as the member web app uses them. Requests and
 * responses are checked against gateway/openapi/openapi.v1.json. Rules follow
 * docs/requirements/business-rules-v1.md, for as much as a client can observe.
 */
export class FakeGateway {
  origin = "";
  readonly requests: { username: string; operation: string; key?: string; authorization: string }[] = [];

  readonly #oidc: FakeOidc;
  readonly #storage?: FakeStorage;
  readonly #livekit?: FakeLiveKit;
  /** Seconds that signed links of this person work. */
  readonly #linkSeconds = new Map<string, number>();
  readonly #accounts = new Map<string, Schemas["Account"]>();
  readonly #groups = new Map<string, Group>();
  readonly #reports: Schemas["Report"][] = [];
  readonly #hiddenProfiles = new Set<string>();
  readonly #failures = new Map<string, Failure[]>();
  readonly #unbuilt = new Set<string>();
  readonly #results = new Map<string, { request: string; status: number; body: unknown }>();
  readonly #lastToken = new Map<string, string>();
  #server?: http.Server;
  readonly #sockets = new WebSocketServer({ noServer: true, autoPong: false });
  readonly #watching = new Map<WebSocket, string>();
  readonly #silent = new Set<string>();
  /** Whom somebody has blocked, the latest first. */
  readonly #blocks = new Map<string, string[]>();
  /** When somebody can remind again, by group, creditor and debtor. */
  readonly #reminded = new Map<string, string>();
  readonly #preferences = new Map<string, Schemas["Preferences"]>();

  constructor(oidc: FakeOidc, storage?: FakeStorage, livekit?: FakeLiveKit) {
    this.#oidc = oidc;
    this.#storage = storage;
    this.#livekit = livekit;
  }

  readonly #seen = new Map<string, number>();

  // Controls for tests. Over HTTP: POST /__test/<name> with a JSON array of arguments.

  /** Create an account directly, as if this person had registered earlier. */
  register(username: string, displayName = username): string {
    const accountId = randomUUID();
    this.#accounts.set(username, {
      accountId, displayName, avatarUrl: "", status: "ACCOUNT_STATUS_ACTIVE", platformRole: "PLATFORM_ROLE_NONE",
      ageAssurance: "AGE_ASSURANCE_SELF_DECLARED",
      contacts: [{ contactId: randomUUID(), kind: "CONTACT_KIND_EMAIL", address: `${username}@example.com`, verified: true }],
      organizations: [],
      createTime: later(0),
    });
    return accountId;
  }

  /** How often this person's client has called an operation. */
  sent(username: string, operation: string): number {
    return this.requests.filter((one) => one.username === username && one.operation === operation).length;
  }

  setAccountStatus(username: string, status: Schemas["AccountStatus"]): void {
    this.#accounts.get(username)!.status = status;
  }

  accountStatus(username: string): Schemas["AccountStatus"] {
    return this.#accounts.get(username)!.status;
  }

  preferencesOf(username: string): Schemas["Preferences"] {
    return this.#preferences.get(username) ?? { pushEnabled: true, emailEnabled: false, smsEnabled: false, mutedKinds: [] };
  }

  setPreferences(username: string, preferences: Schemas["Preferences"]): void {
    this.#preferences.set(username, preferences);
  }

  reportsIn(groupId: string): Schemas["Report"][] {
    return this.#reports.filter((r) => r.groupId === groupId);
  }

  /** Create a group of these registered people. The first is the owner. */
  createGroup(name: string, usernames: string[]): string {
    const [owner, ...others] = usernames.map((username) => this.#accounts.get(username)!);
    const group = this.#newGroup(owner!, { name });
    for (const other of others) this.#join(group, other);
    return group.value.groupId;
  }

  /** As if the group existed since then. */
  setGroupCreated(groupId: string, createTime: string): void {
    this.#groups.get(groupId)!.value.createTime = createTime;
  }

  joinGroup(groupId: string, username: string): void {
    this.#join(this.#groups.get(groupId)!, this.#accounts.get(username)!);
  }

  /** Add an expense that `payer` paid and that is split equally between these people. */
  addExpense(groupId: string, payer: string, description: string, amountMinor: string, usernames: string[], currencyCode = "INR"): string {
    const group = this.#groups.get(groupId)!;
    const id = (username: string) => this.#accounts.get(username)!.accountId;
    return group.ledger.create(id(payer), memberIds(group), {
      description, currencyCode, amountMinor, payerAccountId: id(payer), splitMethod: "SPLIT_METHOD_EQUAL", shares: usernames.map((u) => ({ accountId: id(u) })),
    }).expenseId;
  }

  /** Plan an event that starts in this many minutes. */
  addEvent(groupId: string, creator: string, title: string, inMinutes: number, options: Schemas["CreateEventBody"] = {}): string {
    return this.#groups.get(groupId)!.calendar.create(this.#accounts.get(creator)!.accountId, {
      title, startTime: later(inMinutes * 60_000), timeZone: "Asia/Kolkata", startAction: "START_ACTION_NOTIFY", ...options,
    }).eventId;
  }

  /** Let an event come closer by this many minutes, or begin. */
  shiftEvent(groupId: string, eventId: string, minutes: number): void {
    this.#groups.get(groupId)!.calendar.shift(eventId, minutes);
  }

  /** Leave for an event or arrive as this person, from another device. */
  goAs(groupId: string, eventId: string, username: string, step: Schemas["JourneyStep"]): void {
    this.#groups.get(groupId)!.calendar.go(eventId, this.#accounts.get(username)!.accountId, step);
  }

  forgetEventCreator(groupId: string, eventId: string): void {
    this.#groups.get(groupId)!.calendar.forgetCreator(eventId);
  }

  eventAsStored(groupId: string, eventId: string): unknown {
    return this.#groups.get(groupId)!.calendar.find(eventId);
  }

  triggeredIn(groupId: string): string[] {
    return this.#groups.get(groupId)!.calendar.triggered;
  }

  /** Share a position as this person, from another device. Again: move. */
  shareAs(groupId: string, username: string, latitude: number, longitude: number): string {
    const { places } = this.#groups.get(groupId)!;
    const { accountId } = this.#accounts.get(username)!;
    const sessionId = places.active().find((s) => s.value.accountId === accountId)?.value.sessionId
      ?? places.start(accountId, { duration: "SHARING_DURATION_ONE_HOUR", consent: true }).sessionId;
    places.publish(sessionId, accountId, { sequence: String(Date.now()), position: { latitude, longitude, accuracyMeters: 12, captureTime: later(0) } });
    return sessionId;
  }

  endSharing(groupId: string, username: string): void {
    this.#groups.get(groupId)!.places.revoke(this.#accounts.get(username)!.accountId);
  }

  /** What this person's own device has sent, and whether it still shares. */
  sharedBy(groupId: string, username: string): { isActive: boolean; position?: Schemas["Position"] } {
    const { accountId } = this.#accounts.get(username)!;
    const last = [...this.#groups.get(groupId)!.places.sharing.values()].filter((s) => s.value.accountId === accountId).at(-1);
    return { isActive: last?.value.status === "SHARING_STATUS_ACTIVE", position: last?.position };
  }

  pinAs(groupId: string, username: string, label: string, latitude: number, longitude: number): string {
    return this.#groups.get(groupId)!.places.addPin(this.#accounts.get(username)!.accountId, { label, position: { latitude, longitude, captureTime: later(0) } }).pinId;
  }

  /** Start a call as this person, from another device. */
  callAs(groupId: string, username: string, kind: "AUDIO" | "VIDEO" = "AUDIO"): string {
    const group = this.#groups.get(groupId)!;
    return group.calls.start(this.#accounts.get(username)!.accountId, `CALL_KIND_${kind}`, memberIds(group)).callId;
  }

  /** Take a seat as this person, without a browser: they are in the call, but neither heard nor seen. */
  joinAs(groupId: string, callId: string, username: string): void {
    const { accountId } = this.#accounts.get(username)!;
    this.#groups.get(groupId)!.calls.join(callId, accountId);
    this.#livekit!.seat(callId, this.#groups.get(groupId)!.calls.identityOf(callId, accountId)!);
  }

  declineAs(groupId: string, callId: string, username: string): void {
    this.#groups.get(groupId)!.calls.decline(callId, this.#accounts.get(username)!.accountId);
  }

  leaveAs(groupId: string, callId: string, username: string): void {
    this.#groups.get(groupId)!.calls.leave(callId, this.#accounts.get(username)!.accountId);
  }

  endCallAs(groupId: string, callId: string, username: string): void {
    this.#groups.get(groupId)!.calls.end(callId, this.#accounts.get(username)!.accountId, true);
  }

  callAsStored(groupId: string, callId: string): Schemas["Call"] {
    return this.#groups.get(groupId)!.calls.find(callId);
  }

  /** What this person's row in the call says. */
  inCall(groupId: string, callId: string, username: string): Schemas["Participant"] | undefined {
    const { accountId } = this.#accounts.get(username)!;
    return this.#groups.get(groupId)!.calls.find(callId).participants.find((p) => p.accountId === accountId);
  }

  setCallLimit(groupId: string, people: number): void {
    this.#groups.get(groupId)!.calls.maximum = people;
  }

  /** Let the call reach its time limit in this many seconds. */
  setCallDeadline(groupId: string, callId: string, seconds: number): void {
    this.#groups.get(groupId)!.calls.find(callId).endDeadline = later(seconds * 1000);
  }

  refuseMedia(username: string, isRefused: boolean): void {
    this.#livekit!.refuse(this.#accounts.get(username)!.accountId, isRefused);
  }

  /** LiveKit ends this person's connection for a reason of its own. */
  failMedia(username: string): void {
    this.#livekit!.fail(this.#accounts.get(username)!.accountId);
  }

  dropMedia(username: string): void {
    this.#livekit!.drop(this.#accounts.get(username)!.accountId);
  }

  speakAs(username: string, active: boolean): void {
    this.#livekit!.speak(this.#accounts.get(username)!.accountId, active);
  }

  /** Every request that has reached LiveKit. */
  livekitRequests(): FakeLiveKit["requests"] {
    return this.#livekit!.requests;
  }

  /** Open live connections of this person. */
  watching(username: string): number {
    return [...this.#watching.values()].filter((name) => name === username).length;
  }

  /** The connections stay open, but nothing arrives any more, as after a network failure. */
  silence(username: string, silent = true): void {
    if (silent) this.#silent.add(username);
    else this.#silent.delete(username);
  }

  dropConnections(username: string): void {
    for (const [socket, name] of this.#watching) if (name === username) socket.terminate();
  }

  setGroupStatus(groupId: string, status: Schemas["GroupStatus"]): void {
    this.#groups.get(groupId)!.value.status = status;
    if (status !== "GROUP_STATUS_ACTIVE") this.#groups.get(groupId)!.places.revoke();
    if (status !== "GROUP_STATUS_ACTIVE") this.#groups.get(groupId)!.calls.revoke();
  }

  /** Remove somebody, as if the owner had done it elsewhere. */
  removeFromGroup(groupId: string, username: string): void {
    this.#endMembership(this.#groups.get(groupId)!, this.#accounts.get(username)!.accountId);
  }

  inviteToGroup(groupId: string, options: { address?: string; expired?: boolean } = {}): string {
    const group = this.#groups.get(groupId)!;
    const owner = [...this.#accounts.values()].find((a) => a.accountId === group.value.ownerAccountId)!;
    const invitation = this.#newInvitation(group, owner, options.address);
    if (options.expired) invitation.value.expireTime = later(-HOUR);
    return invitation.token;
  }

  /** Write in the chat as this person, from another device. */
  sayAs(groupId: string, username: string, text: string, more: Partial<Schemas["ChatMessage"]> = {}): string {
    return this.#say(this.#groups.get(groupId)!, this.#accounts.get(username)!.accountId, text, more).messageId;
  }

  reactAs(groupId: string, username: string, messageId: string, kind: Schemas["ChatReactionKind"]): void {
    const group = this.#groups.get(groupId)!;
    this.#react(group, group.chat.find((m) => m.messageId === messageId)!, this.#accounts.get(username)!.accountId, kind);
  }

  /** Delete a message as its author, from another device. */
  eraseIn(groupId: string, messageId: string): void {
    this.#erase(this.#groups.get(groupId)!.chat, messageId);
  }

  /** How many messages in this group this person has not seen. */
  unreadBy(groupId: string, username: string): number {
    return this.#unread(this.#groups.get(groupId)!, this.#accounts.get(username)!.accountId);
  }

  /** Block somebody as this person, from another device. */
  blockAs(username: string, other: string): void {
    this.#block(this.#accounts.get(username)!.accountId, this.#accounts.get(other)!.accountId);
  }

  /** Ask the group as this person, from another device. */
  askAs(groupId: string, username: string, question: string, options: string[]): string {
    return this.#groups.get(groupId)!.polls.create(this.#accounts.get(username)!.accountId, { question, options }).value.pollId;
  }

  voteAs(groupId: string, username: string, pollId: string, option: string): void {
    const { polls } = this.#groups.get(groupId)!;
    polls.vote(pollId, this.#accounts.get(username)!.accountId, polls.find(pollId).value.options.find(({ text }) => text === option)!.optionId);
  }

  pollsIn(groupId: string): { pollId: string }[] {
    return this.#groups.get(groupId)!.polls.list().map(({ value: { pollId } }) => ({ pollId }));
  }

  closePollAs(groupId: string, username: string, pollId: string): void {
    this.#groups.get(groupId)!.polls.close(pollId, this.#accounts.get(username)!.accountId, false);
  }

  addFolder(groupId: string, username: string, name: string): string {
    return this.#newFolder(this.#groups.get(groupId)!, this.#accounts.get(username)!.accountId, name).folderId;
  }

  deleteFolderIn(groupId: string, folderId: string): void {
    this.#dropFolder(this.#groups.get(groupId)!, folderId);
  }

  /** The captions of the photos in this folder, the newest first. */
  captionsIn(groupId: string, folderId: string): string[] {
    return this.#groups.get(groupId)!.album.photos.filter((photo) => photo.folderId === folderId).map(({ caption }) => caption);
  }

  chatIn(groupId: string): Schemas["ChatMessage"][] {
    return this.#groups.get(groupId)!.chat;
  }

  /** The person's app was last open this many minutes ago. */
  seeAs(username: string, minutesAgo: number): void {
    this.#seen.set(this.#accounts.get(username)!.accountId, Date.now() - minutesAgo * 60_000);
  }

  /** Add an invented picture to the album, as if this member had uploaded it. */
  addPhoto(groupId: string, username: string, caption = "", seed = 0, createTime = later(0)): string {
    const group = this.#groups.get(groupId)!;
    const bytes = landscape(seed);
    const photo: Schemas["Photo"] = {
      photoId: randomUUID(), groupId, uploaderAccountId: this.#accounts.get(username)!.accountId, status: "PHOTO_STATUS_READY", contentType: "image/png",
      byteSize: String(bytes.length), width: 320, height: 240, thumbnailReady: true, caption, createTime, folderId: "",
    };
    this.#storage!.objects.set(`photos/${photo.photoId}`, { bytes, type: "image/png" });
    group.album.photos.unshift(photo);
    return photo.photoId;
  }

  setGroupPictures(groupId: string, photoId: string): void {
    Object.assign(this.#groups.get(groupId)!.value, { picturePhotoId: photoId, bannerPhotoId: photoId });
  }

  deletePhoto(groupId: string, photoId: string): void {
    const { album } = this.#groups.get(groupId)!;
    album.photos = album.photos.filter((p) => p.photoId !== photoId);
  }

  /** While held, photos have no preview yet. */
  holdThumbnails(groupId: string, held: boolean): void {
    this.#groups.get(groupId)!.album.thumbnailsHeld = held;
  }

  /** What uploads that have not ended still hold. */
  reservedIn(groupId: string): number {
    return reservedBytes(this.#groups.get(groupId)!.album);
  }

  setStorageLimit(groupId: string, bytes: number): void {
    this.#groups.get(groupId)!.album.limit = bytes;
  }

  /** Links this person gets from now on work this long. 0: they have already expired. Null: as usual. */
  setLinkLifetime(username: string, seconds: number | null): void {
    if (seconds === null) this.#linkSeconds.delete(username);
    else this.#linkSeconds.set(username, seconds);
  }

  /** Leave this person out of /v1/profiles, as for a deleted account. */
  hideProfile(username: string): void {
    this.#hiddenProfiles.add(this.#accounts.get(username)!.accountId);
  }

  /** Fail this person's next call of an operation. With afterCommit the change is made first. */
  failNext(username: string, operation: string, failure: Failure): void {
    const key = `${username} ${operation}`;
    this.#failures.set(key, [...(this.#failures.get(key) ?? []), failure]);
  }

  /** Answer this person as the real gateway does for an operation that no service implements yet. */
  notBuilt(username: string, operation: string): void {
    this.#unbuilt.add(`${username} ${operation}`);
  }

  /** Refuse the access token this person used last, although it has not expired. */
  rejectCurrentToken(username: string): void {
    this.#oidc.blockAccessToken(this.#lastToken.get(username)!);
  }

  // The remaining controls act on the identity provider.

  setTokenLifetime(username: string, seconds: number): void {
    this.#oidc.tokenLifetime.set(username, seconds);
  }

  failRefresh(username: string, failure: "invalid_grant" | "unavailable" | null): void {
    if (failure) this.#oidc.refreshFailure.set(username, failure);
    else this.#oidc.refreshFailure.delete(username);
  }

  async start(port = 0): Promise<this> {
    this.#server = http.createServer((request, response) => {
      const reply = (status: number, body: unknown, requestId: string) => {
        response.writeHead(status, { "content-type": "application/json", "x-request-id": requestId, "cache-control": "no-store" }).end(JSON.stringify(body));
      };
      const requestId = String(request.headers["x-request-id"] ?? randomUUID());
      this.#handle(request).then(
        ({ status, body }) => reply(status, body, requestId),
        (error: unknown) => {
          if (!(error instanceof Refusal)) console.error("fake gateway:", error);
          const { status, reason, message } = error instanceof Refusal ? error : new Refusal(500, "INTERNAL", "Internal error");
          reply(status, { error: { code: reason, reason, message, requestId } }, requestId);
        },
      );
    });
    this.#server.on("upgrade", (request, socket, head) => {
      socket.on("error", () => {}); // Whoever is refused may hang up at once. Without this, that ends the whole test run.
      this.#watcher(request).then(
        ({ username, account, group }) => this.#sockets.handleUpgrade(request, socket, head, (opened) => this.#watch(opened, username, account, group)),
        (error: unknown) => {
          const { status, reason, message } = error instanceof Refusal ? error : new Refusal(500, "INTERNAL", "Internal error");
          const body = JSON.stringify({ error: { code: reason, reason, message, requestId: "" } });
          socket.end(`HTTP/1.1 ${status} Refused\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`);
        },
      );
    });
    this.#server.keepAliveTimeout = 120_000; // Longer than any pause between a test's requests.
    await new Promise<void>((resolve) => this.#server!.listen(port, "127.0.0.1", resolve));
    this.origin = `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    for (const socket of this.#watching.keys()) socket.terminate();
    this.#server?.closeAllConnections();
    await new Promise((resolve) => this.#server?.close(resolve));
  }

  /** Who may open the live WebSocket of gateway/src/circleup_gateway/routers/location.py. */
  async #watcher(request: http.IncomingMessage) {
    const authorization = request.headers.authorization ?? "";
    const username = await this.#oidc.userOf(authorization.replace(/^Bearer /, ""));
    if (!username) throw new Refusal(401, "UNAUTHENTICATED", "Sign in to continue");
    this.#lastToken.set(username, authorization.replace(/^Bearer /, ""));
    this.requests.push({ username, operation: "watchLiveLocations", authorization });
    const account = this.#accounts.get(username);
    if (account?.status !== "ACCOUNT_STATUS_ACTIVE") throw new Refusal(403, "ACCOUNT_NOT_ACTIVE");
    const failure = this.#failures.get(`${username} watchLiveLocations`)?.shift();
    if (failure) throw new Refusal(failure.status, failure.reason, failure.message);
    return { username, account, group: this.#groups.get(/^\/v1\/groups\/([^/]+)\/location\/live\/stream$/.exec(request.url!)?.[1] ?? "") };
  }

  /** Current positions, then changes. Ends when access ends, with the reason. */
  #watch(socket: WebSocket, username: string, account: Schemas["Account"], group: Group | undefined): void {
    this.#watching.set(socket, username);
    const sent = new Map<string, string>();
    const look = () => {
      if (this.#silent.has(username)) return;
      const reason = account.status !== "ACCOUNT_STATUS_ACTIVE" ? "ACCOUNT_NOT_ACTIVE" : !group || !memberIds(group).has(account.accountId) ? "NOT_A_MEMBER"
        : group.value.status !== "GROUP_STATUS_ACTIVE" ? "GROUP_NOT_ACTIVE" : undefined;
      if (reason) {
        clearInterval(timer);
        socket.send(JSON.stringify({ error: { code: reason, reason, message: "Refused", requestId: "" } }));
        return socket.close(1008);
      }
      const live = new Map(group!.places.live().map((one) => [one.sessionId, one]));
      for (const id of sent.keys()) if (!live.has(id) && sent.delete(id)) socket.send(JSON.stringify({ endedSessionId: id }));
      for (const [id, one] of live) {
        const text = JSON.stringify({ updated: one });
        if (sent.get(id) !== text) socket.send(text);
        sent.set(id, text);
      }
    };
    const timer = setInterval(look, 50);
    socket.on("ping", (data) => { if (!this.#silent.has(username)) socket.pong(data); });
    socket.on("error", () => undefined);
    socket.on("close", () => { clearInterval(timer); this.#watching.delete(socket); });
    look();
  }

  async #handle(request: http.IncomingMessage): Promise<{ status: number; body: unknown }> {
    const url = new URL(request.url!, this.origin);
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString();
    const body: unknown = text ? JSON.parse(text) : undefined;

    if (url.pathname.startsWith("/__test/")) {
      const control = (this as unknown as Record<string, (...args: unknown[]) => unknown>)[url.pathname.slice("/__test/".length)]!;
      return { status: 200, body: { result: control.apply(this, body as unknown[]) ?? null } };
    }

    const authorization = request.headers.authorization ?? "";
    const token = authorization.replace(/^Bearer /, "");
    const username = await this.#oidc.userOf(token);
    if (!username) throw new Refusal(401, "UNAUTHENTICATED", "Sign in to continue");
    this.#lastToken.set(username, token);
    const found = match(request.method!, url.pathname);
    if (!found) throw new Refusal(404, "NOT_FOUND", "No such route");
    const { operation, path } = found;
    const key = request.headers["idempotency-key"] as string | undefined;
    this.requests.push({ username, operation, key, authorization });

    const account = this.#accounts.get(username);
    if (account && account.status !== "ACCOUNT_STATUS_ACTIVE") throw new Refusal(403, "ACCOUNT_NOT_ACTIVE", "This account is not active");
    if (!account && operation !== "registerAccount") throw new Refusal(403, "ACCOUNT_NOT_REGISTERED", "Complete registration to continue");
    const wrong = requestProblems(operation, url.searchParams, body);
    if (wrong) throw invalid(wrong);

    if (this.#unbuilt.has(`${username} ${operation}`)) throw new Refusal(501, "NOT_IMPLEMENTED", "Not implemented");
    const failure = this.#failures.get(`${username} ${operation}`)?.shift();
    if (failure && !failure.afterCommit) throw new Refusal(failure.status, failure.reason, failure.message);
    const result = this.#once(key && `${username} ${operation} ${key}`, `${url.pathname} ${text}`, () => {
      const handler = this.#operations[operation];
      if (!handler) throw new Refusal(501, "NOT_IMPLEMENTED", "Not implemented");
      const content = structuredClone(handler({ key, account, username, path, query: url.searchParams, body: (body ?? {}) as Body }));
      return { status: checkResponse(operation, content), body: content };
    });
    if (failure) throw new Refusal(failure.status, failure.reason, failure.message);
    return result;
  }

  /** Idempotency as docs/api-contracts.md specifies it. */
  #once(key: string | undefined, request: string, execute: () => { status: number; body: unknown }) {
    const stored = key ? this.#results.get(key) : undefined;
    if (stored && stored.request !== request) throw new Refusal(409, "IDEMPOTENCY_KEY_REUSED");
    if (stored) return stored;
    const result = execute();
    if (key) this.#results.set(key, { request, ...result });
    return result;
  }

  readonly #operations: Record<string, (call: Call) => unknown> = {
    registerAccount: ({ account, username, body }) => {
      if (account) throw new Refusal(409, "ALREADY_EXISTS", "This sign-in already has an account");
      if (!body.displayName?.trim()) throw invalid("Display name is required");
      const adultSince = new Date();
      adultSince.setUTCFullYear(adultSince.getUTCFullYear() - 18);
      if (new Date(body.dateOfBirth!) > adultSince) throw new Refusal(422, "AGE_NOT_ELIGIBLE");
      this.register(username, body.displayName.trim());
      return { account: this.#accounts.get(username) };
    },
    getMyAccount: ({ account }) => ({ account }),
    updateMyProfile: ({ account, body }) => {
      if (body.displayName !== undefined) {
        if (!body.displayName.trim()) throw invalid("Display name is required");
        account!.displayName = body.displayName.trim();
      }
      return { account };
    },
    // What the other services erase is not visible to the person any more.
    deleteMyAccount: ({ account }) => {
      account!.status = "ACCOUNT_STATUS_DELETED";
      this.#hiddenProfiles.add(account!.accountId);
      return { deletionDueTime: later(30 * 24 * HOUR) };
    },
    // Every token from before is refused, also after a refresh.
    revokeMySessions: ({ username }) => {
      for (const request of this.requests) if (request.username === username) this.#oidc.blockAccessToken(request.authorization.replace(/^Bearer /, ""));
      this.#oidc.refreshFailure.set(username, "invalid_grant");
      return {};
    },
    getPreferences: ({ username }) => ({ preferences: this.preferencesOf(username) }),
    blockAccount: ({ account, body }) => {
      const { invitationId, blockedAccountId } = body as Schemas["BlockAccountBody"];
      const target = invitationId ? this.#usableInvitation({ invitationId }).invitation.value.inviterAccountId : blockedAccountId;
      if (!target) throw invalid("blocked_account_id or invitation_id is required");
      if (target === account!.accountId) throw invalid("You cannot block yourself");
      if (!invitationId && !this.#groupsOf(account!).some((g) => memberIds(g).has(target) || g.former.has(target))) throw new Refusal(404, "NOT_FOUND");
      this.#block(account!.accountId, target);
      return {};
    },
    unblockAccount: ({ account, path }) => {
      this.#blocks.set(account!.accountId, this.#blockedBy(account!.accountId).filter((id) => id !== path.accountId));
      return {};
    },
    listBlockedAccounts: ({ account }) => ({ accounts: this.#blockedBy(account!.accountId).map((accountId) => ({ accountId, displayName: this.#nameOf(accountId), createTime: later(0) })) }),
    listUnreadChats: ({ account }) => ({
      chats: this.#groupsOf(account!).map((group) => ({ groupId: group.value.groupId, count: this.#unread(group, account!.accountId) })).filter(({ count }) => count > 0),
    }),
    markChatRead: (call) => {
      const { read } = this.#viewed(call);
      read.set(call.account!.accountId, Math.max(read.get(call.account!.accountId) ?? 0, Number(call.body.sequence)));
      return {};
    },
    updatePreferences: ({ username, body }) => {
      const { mutedGroupIds } = this.preferencesOf(username);
      this.#preferences.set(username, { ...(body as { preferences?: Schemas["Preferences"] }).preferences!, ...(mutedGroupIds && { mutedGroupIds }) });
      return { preferences: this.preferencesOf(username) };
    },
    setGroupMute: ({ username, path, body }) => {
      const before = this.preferencesOf(username);
      const others = (before.mutedGroupIds ?? []).filter((id) => id !== path.groupId);
      this.#preferences.set(username, { ...before, mutedGroupIds: (body as Schemas["SetGroupMuteBody"]).muted ? [...others, path.groupId!] : others });
      return { preferences: this.preferencesOf(username) };
    },
    startContactVerification: ({ account, body }) => {
      const contact: Schemas["Contact"] = { contactId: randomUUID(), kind: body.kind as Schemas["ContactKind"], address: body.address!, verified: false };
      account!.contacts.push(contact);
      return { contact, codeExpireTime: later(HOUR / 6) };
    },
    confirmContactVerification: ({ account, path, body }) => {
      const contact = account!.contacts.find((c) => c.contactId === path.contactId);
      if (!contact) throw new Refusal(404, "NOT_FOUND");
      if (body.code !== "123456") throw new Refusal(422, "CONTACT_NOT_VERIFIED", "The code is wrong or has expired");
      contact.verified = true;
      return { contact };
    },
    batchGetProfiles: ({ account, query }) => {
      const visible = new Set([account!.accountId, ...this.#groupsOf(account!).flatMap((g) => [...g.members.map((m) => m.accountId), ...g.former])]);
      const profiles = [...this.#accounts.values()]
        .filter((a) => query.getAll("accountIds").includes(a.accountId) && visible.has(a.accountId) && !this.#hiddenProfiles.has(a.accountId))
        .map(({ accountId, displayName, avatarUrl }) => ({ accountId, displayName, avatarUrl }));
      return { profiles };
    },
    createGroup: ({ account, body }) => {
      if (!body.name?.trim()) throw invalid("Name is required");
      if (body.name.length > 100) throw invalid("Name must be at most 100 characters");
      return { group: this.#newGroup(account!, body).value };
    },
    listMyGroups: ({ account, query }) => {
      const { items, nextPageToken } = page(this.#groupsOf(account!), query);
      return { groups: items.map((g) => g.value), nextPageToken };
    },
    getGroup: (call) => ({ group: this.#groupOf(call).value }),
    updateGroup: (call) => {
      const { value } = this.#ownedGroup(call);
      const { expectedVersion, ...body } = call.body as Schemas["UpdateGroupBody"];
      if (value.status === "GROUP_STATUS_CLOSED") throw new Refusal(422, "GROUP_NOT_ACTIVE");
      if (body.name !== undefined && !body.name.trim()) throw invalid("name is required");
      if (body.colour === "GROUP_COLOUR_UNSPECIFIED") throw invalid("colour is unknown");
      if (expectedVersion !== value.version) throw new Refusal(409, "STALE_VERSION");
      Object.assign(value, body, { version: String(Number(value.version) + 1) });
      return { group: value };
    },
    listMembers: (call) => {
      const { items, nextPageToken } = page(this.#groupOf(call).members, call.query);
      const members = items.map((member) => {
        const seen = this.#seen.get(member.accountId);
        return seen ? { ...member, online: seen > Date.now() - 130_000, lastSeenTime: new Date(seen).toISOString() } : member;
      });
      return { members, nextPageToken };
    },
    reportPresence: ({ account }) => {
      this.#seen.set(account!.accountId, Date.now());
      return {};
    },
    sendChatMessage: (call) => {
      const text = call.body.text?.trim() ?? "";
      const { replyTo, photoId = "" } = call.body;
      if ((!text && !photoId) || text.length > 2000) throw invalid("text must be 1 to 2000 characters");
      if (!call.key) throw new Refusal(400, "IDEMPOTENCY_KEY_REQUIRED");
      const group = this.#active(call);
      const quoted = replyTo ? this.#message(group, call.account!, replyTo) : undefined;
      return { message: this.#shown(group, call.account!, this.#say(group, call.account!.accountId, text, { photoId, ...(quoted && { quote: { messageId: quoted.messageId, accountId: "", text: "", photoId: "" } }) })) };
    },
    editChatMessage: (call) => {
      const group = this.#active(call);
      const message = this.#message(group, call.account!, call.path.messageId!);
      const text = call.body.text?.trim() ?? "";
      if (message.accountId !== call.account!.accountId) throw new Refusal(404, "NOT_FOUND", "This message was not found");
      if (!text && !message.photoId) throw invalid("text must be 1 to 2000 characters");
      if (Date.parse(message.createTime!) < Date.now() - 15 * 60_000) throw new Refusal(422, "FAILED_PRECONDITION", "A message can be edited for 15 minutes");
      Object.assign(message, { text, editTime: later(0), change: this.#nextChange(group.chat) });
      return { message: this.#shown(group, call.account!, message) };
    },
    setChatReaction: (call) => {
      const group = this.#active(call);
      const message = this.#message(group, call.account!, call.path.messageId!);
      this.#react(group, message, call.account!.accountId, call.body.kind as Schemas["ChatReactionKind"]);
      return { message: this.#shown(group, call.account!, message) };
    },
    listChatMessages: (call) => {
      const group = this.#viewed(call);
      const chat = group.chat.map((m) => this.#shown(group, call.account!, m));
      const [size, after, before] = [Number(call.query.get("pageSize") ?? 50), call.query.get("afterChange"), call.query.get("beforeSequence")];
      const latestChange = String(Math.max(0, ...chat.map((m) => Number(m.change))));
      if (after !== null) {
        const found = chat.filter((m) => Number(m.change) > Number(after)).sort((a, b) => Number(a.change) - Number(b.change));
        return { messages: found.slice(0, size), latestChange: found.slice(0, size).at(-1)?.change ?? latestChange, more: found.length > size };
      }
      const found = chat.filter((m) => before === null || Number(m.sequence) < Number(before));
      return { messages: found.slice(-size), latestChange, more: found.length > size };
    },
    deleteChatMessage: (call) => {
      const { chat } = this.#viewed(call);
      const message = chat.find((m) => m.messageId === call.path.messageId && m.accountId === call.account!.accountId);
      if (!message) throw new Refusal(404, "NOT_FOUND", "This message was not found");
      if (!message.deleted) this.#erase(chat, message.messageId);
      return {};
    },
    createInvitation: (call) => {
      const { channel, address } = call.body;
      const isLink = channel === "INVITATION_CHANNEL_LINK";
      if (!channel || channel === "INVITATION_CHANNEL_UNSPECIFIED") throw invalid("channel is required");
      if (isLink === Boolean(address)) throw invalid(isLink ? "A link invitation has no address" : "An address is required");
      const group = this.#ownedGroup(call);
      // An invitation to an address replaces the open one to the same address.
      for (const i of group.invitations) if (address && i.address === address && i.value.status === "INVITATION_STATUS_PENDING") i.value.status = "INVITATION_STATUS_REVOKED";
      const { value, token } = this.#newInvitation(group, call.account!, address);
      return { invitation: value, token: value.channel === "INVITATION_CHANNEL_LINK" ? token : "" };
    },
    removeMember: (call) => {
      const group = this.#ownedGroup(call);
      if (call.path.accountId === call.account!.accountId) throw new Refusal(422, "OWNER_MUST_TRANSFER");
      this.#endMembership(group, call.path.accountId!);
      return {};
    },
    leaveGroup: ({ account, path }) => {
      const group = this.#groups.get(path.groupId!);
      const isMember = group?.members.some((m) => m.accountId === account!.accountId);
      if (!group || (!isMember && !group.former.has(account!.accountId))) throw new Refusal(403, "NOT_A_MEMBER");
      if (!isMember) return {}; // A repeated request.
      if (group.value.ownerAccountId === account!.accountId && group.members.length > 1) throw new Refusal(422, "OWNER_MUST_TRANSFER");
      const closes = group.members.length === 1;
      this.#endMembership(group, account!.accountId);
      if (closes) group.value.status = "GROUP_STATUS_CLOSED";
      return {};
    },
    transferOwnership: (call) => {
      const group = this.#ownedGroup(call);
      const target = call.body.newOwnerAccountId;
      if (target === call.account!.accountId) throw invalid("You already own this group");
      if (!group.members.some((m) => m.accountId === target)) throw new Refusal(404, "NOT_A_MEMBER");
      if ([...this.#accounts.values()].find((a) => a.accountId === target)?.status !== "ACCOUNT_STATUS_ACTIVE") throw new Refusal(422, "FAILED_PRECONDITION");
      group.value.ownerAccountId = target!;
      for (const m of group.members) m.role = m.accountId === target ? "MEMBER_ROLE_OWNER" : "MEMBER_ROLE_MEMBER";
      return { group: group.value };
    },
    listGroupInvitations: (call) => {
      const status = call.query.get("status");
      const { items, nextPageToken } = page(this.#ownedGroup(call).invitations.filter((i) => !status || i.value.status === status), call.query);
      return { invitations: items.map((i) => i.value), nextPageToken };
    },
    revokeInvitation: (call) => {
      const invitation = this.#ownedGroup(call).invitations.find((i) => i.value.invitationId === call.path.invitationId);
      if (!invitation) throw new Refusal(404, "NOT_FOUND");
      invitation.value.status = "INVITATION_STATUS_REVOKED";
      return {};
    },
    listPhotos: (call) => {
      const { album } = this.#viewed(call);
      const { items, nextPageToken } = page(album.photos.filter((p) => isWithin(p.createTime, call.query, "create")).filter((p) => !call.query.get("folderId") || p.folderId === this.#folderOf(call, call.query.get("folderId")!).folderId), call.query);
      return { photos: items.map((p) => ({ ...p, thumbnailReady: !album.thumbnailsHeld })), nextPageToken };
    },
    getPhoto: (call) => {
      const photo = this.#viewed(call).album.photos.find((p) => p.photoId === call.path.photoId);
      if (!photo) throw new Refusal(404, "NOT_FOUND", "No such photo");
      return { photo };
    },
    getStorageUsage: (call) => {
      const { album } = this.#viewed(call);
      return { usedBytes: String(usedBytes(album)), reservedBytes: String(reservedBytes(album)), limitBytes: String(album.limit) };
    },
    getEffectiveRules: (call) => {
      this.#groupOf(call);
      return { rules: { imagesEnabled: true, acceptedImageTypes: ["IMAGE_TYPE_JPEG", "IMAGE_TYPE_PNG", "IMAGE_TYPE_WEBP"], maximumImageBytes: "10000000", groupStorageBytes: "1000000000" }, rulesRevision: "1" };
    },
    listFolders: (call) => {
      const group = this.#viewed(call);
      return { folders: group.folders.map((folder) => this.#counted(group, folder)).sort((a, b) => a.name.localeCompare(b.name)) };
    },
    createFolder: (call) => ({ folder: this.#newFolder(this.#active(call), call.account!.accountId, call.body.name ?? "") }),
    renameFolder: (call) => {
      const [group, folder] = [this.#viewed(call), this.#ownFolder(call)];
      folder.name = this.#freeName(group, call.body.name ?? "", folder.folderId);
      return { folder: this.#counted(group, folder) };
    },
    deleteFolder: (call) => {
      this.#dropFolder(this.#viewed(call), this.#ownFolder(call).folderId);
      return {};
    },
    movePhotos: (call) => {
      const { photoIds = [], folderId = "" } = call.body as Schemas["MovePhotosBody"];
      const { album } = this.#viewed(call);
      if (!photoIds.length || photoIds.length > 100) throw invalid("1 to 100 photos can be moved at once");
      if (folderId) this.#folderOf(call, folderId);
      const photos = photoIds.map((id) => album.photos.find((p) => p.photoId === id));
      if (photos.includes(undefined)) throw new Refusal(404, "NOT_FOUND", "No such photo");
      if (!this.#owns(call) && photos.some((p) => p!.uploaderAccountId !== call.account!.accountId)) throw new Refusal(403, "PERMISSION_DENIED");
      for (const photo of photos) photo!.folderId = folderId;
      return {};
    },
    createUpload: (call) => {
      const { album } = this.#active(call);
      const { contentType = "", sha256 = "", caption = "", folderId = "" } = call.body;
      if (folderId) this.#folderOf(call, folderId);
      const byteSize = Number(call.body.byteSize);
      if (!(byteSize > 0)) throw invalid("byte_size must be positive");
      if (!/^[0-9a-f]{64}$/.test(sha256)) throw invalid("sha256 must be 64 lowercase hexadecimal digits");
      if (caption.length > 500) throw invalid("caption must have at most 500 characters");
      if (!["image/jpeg", "image/png", "image/webp"].includes(contentType)) throw new Refusal(400, "UNSUPPORTED_IMAGE_TYPE");
      if (byteSize > 10_000_000) throw new Refusal(400, "FILE_TOO_LARGE");
      if (usedBytes(album) + reservedBytes(album) + byteSize > album.limit) throw new Refusal(429, "STORAGE_QUOTA_EXCEEDED", "The group's photo storage is full");
      const uploadId = randomUUID();
      album.uploads.set(uploadId, { accountId: call.account!.accountId, contentType, byteSize, caption, folderId, state: "pending" });
      const headers = { "content-type": contentType, "x-amz-checksum-sha256": Buffer.from(sha256, "hex").toString("base64"), "if-none-match": "*" };
      return { uploadId, upload: this.#storage!.sign("PUT", `incoming/${uploadId}`, this.#linkSeconds.get(call.username) ?? 900, headers, byteSize) };
    },
    completeUpload: (call) => {
      const group = this.#active(call);
      const { album, upload } = this.#uploadOf(call, group);
      const photoId = call.path.uploadId!;
      const published = album.photos.find((p) => p.photoId === photoId);
      if (upload.state === "completed" && published) return { photo: published };
      if (upload.state !== "pending") throw new Refusal(422, "FAILED_PRECONDITION", "The upload has ended; start a new one");
      const object = this.#storage!.objects.get(`incoming/${photoId}`);
      if (!object) throw new Refusal(422, "UPLOAD_MISMATCH", "The file has not been uploaded yet");
      const isPng = object.bytes.subarray(1, 4).toString() === "PNG";
      if (!isPng) {
        upload.state = "rejected";
        throw new Refusal(422, "UNSUPPORTED_IMAGE_TYPE");
      }
      upload.state = "completed";
      this.#storage!.objects.set(`photos/${photoId}`, object);
      const photo: Schemas["Photo"] = {
        photoId, groupId: call.path.groupId!, uploaderAccountId: upload.accountId, status: "PHOTO_STATUS_READY", contentType: upload.contentType, byteSize: String(upload.byteSize),
        width: object.bytes.readUInt32BE(16), height: object.bytes.readUInt32BE(20), thumbnailReady: true, caption: upload.caption, createTime: later(0),
        folderId: group.folders.some((f) => f.folderId === upload.folderId) ? upload.folderId : "",
      };
      album.photos.unshift(photo);
      return { photo };
    },
    abortUpload: (call) => {
      const { upload } = this.#uploadOf(call, this.#viewed(call));
      if (upload.state === "completed") throw new Refusal(422, "FAILED_PRECONDITION", "The upload is already complete; delete the photo instead");
      if (upload.state === "pending") upload.state = "aborted";
      return {};
    },
    deletePhoto: (call) => {
      const { album, value } = this.#groupOf(call); // In every state of the group, also with photos switched off.
      const photo = album.photos.find((p) => p.photoId === call.path.photoId);
      if (!photo) throw new Refusal(404, "NOT_FOUND", "No such photo");
      if (![photo.uploaderAccountId, value.ownerAccountId].includes(call.account!.accountId)) throw new Refusal(403, "PERMISSION_DENIED");
      album.photos = album.photos.filter((p) => p !== photo);
      return {};
    },
    createDownloadUrl: (call) => {
      const { album } = this.#viewed(call);
      const photo = album.photos.find((p) => p.photoId === call.path.photoId);
      if (!photo) throw new Refusal(404, "NOT_FOUND", "No such photo");
      if (!["PHOTO_VARIANT_ORIGINAL", "PHOTO_VARIANT_THUMBNAIL"].includes(call.body.variant ?? "")) throw invalid("variant is required");
      if (call.body.variant === "PHOTO_VARIANT_THUMBNAIL" && album.thumbnailsHeld) throw new Refusal(422, "FAILED_PRECONDITION", "The thumbnail is not ready yet");
      return { download: this.#storage!.sign("GET", `photos/${photo.photoId}`, this.#linkSeconds.get(call.username) ?? 60) };
    },
    createExpense: (call) => {
      requireKey(call);
      const group = this.#viewed(call);
      if (group.value.status !== "GROUP_STATUS_ACTIVE") throw new Refusal(422, "GROUP_NOT_ACTIVE");
      return { expense: group.ledger.create(call.account!.accountId, memberIds(group), call.body) };
    },
    listExpenses: (call) => {
      const { items, nextPageToken } = page(this.#viewed(call).ledger.expenses.filter((e) => isWithin(e.expenseTime, call.query, "expense")), call.query);
      return { expenses: items, nextPageToken };
    },
    getExpense: (call) => ({ expense: this.#viewed(call).ledger.find(call.path.expenseId!) }),
    updateExpense: (call) => {
      const group = this.#viewed(call);
      return { expense: group.ledger.update(call.path.expenseId!, call.account!.accountId, memberIds(group), call.body) };
    },
    voidExpense: (call) => ({ expense: this.#viewed(call).ledger.void(call.path.expenseId!, call.account!.accountId) }),
    getBalances: (call) => {
      const group = this.#viewed(call);
      return { currencyCode: group.ledger.currency, balances: group.ledger.balances(memberIds(group)) };
    },
    getSimplifiedDebts: (call) => {
      const { ledger } = this.#viewed(call);
      return { currencyCode: ledger.currency, debts: ledger.simplified() };
    },
    getMyObligations: ({ account }) => {
      const me = account!.accountId;
      return {
        obligations: [...this.#groups.values()].flatMap(({ value, ledger }) => ledger.counterparties(me).map((other) => ({
          groupId: value.groupId, currencyCode: ledger.currency, counterpartyAccountId: other, netMinor: String(ledger.debt(other, me)), counterpartyDisplayName: this.#nameOf(other),
          ...(this.#reminded.has(`${value.groupId} ${me} ${other}`) && { nextReminderTime: this.#reminded.get(`${value.groupId} ${me} ${other}`) }),
        }))).filter((o) => o.netMinor !== "0"),
      };
    },
    remindDebtor: (call) => {
      const { ledger, value, members } = this.#viewed(call);
      const [me, debtor] = [call.account!.accountId, call.path.debtorAccountId!];
      if (!members.some((one) => one.accountId === debtor) || ledger.debt(debtor, me) <= 0n) throw new Refusal(422, "FAILED_PRECONDITION");
      const pair = `${value.groupId} ${me} ${debtor}`;
      if (this.#reminded.has(pair)) throw new Refusal(422, "REMINDED_ALREADY");
      this.#reminded.set(pair, later(24 * HOUR));
      return { nextReminderTime: this.#reminded.get(pair) };
    },
    proposeSettlement: (call) => {
      requireKey(call);
      return { settlement: this.#named(this.#settling(call).ledger.propose(call.account!.accountId, call.body), call) };
    },
    listSettlements: (call) => {
      const { ledger, value, members } = this.#settling(call);
      const me = call.account!.accountId;
      const seesAll = members.some((m) => m.accountId === me) && value.status !== "GROUP_STATUS_SUSPENDED" && value.status !== "GROUP_STATUS_CLOSED";
      const status = call.query.get("status");
      const { items, nextPageToken } = page(ledger.settlements.filter((s) => (!status || s.status === status) && (seesAll || [s.payerAccountId, s.payeeAccountId].includes(me))), call.query);
      return { settlements: items.map((s) => this.#named(s, call)), nextPageToken };
    },
    confirmSettlement: (call) => ({ settlement: this.#named(this.#settling(call).ledger.decide(call.path.settlementId!, call.account!.accountId, "CONFIRMED"), call) }),
    rejectSettlement: (call) => ({ settlement: this.#named(this.#settling(call).ledger.decide(call.path.settlementId!, call.account!.accountId, "REJECTED"), call) }),
    cancelSettlement: (call) => ({ settlement: this.#named(this.#settling(call).ledger.decide(call.path.settlementId!, call.account!.accountId, "CANCELLED"), call) }),
    createEvent: (call) => {
      const { calendar, polls } = this.#active(call);
      const { pollId, ...body } = call.body as Schemas["CreateEventBody"];
      const poll = pollId ? polls.forEvent(pollId, call.account!.accountId, this.#owns(call)) : undefined;
      const event = calendar.create(call.account!.accountId, body);
      if (poll) poll.value.eventId = event.eventId;
      return { event: this.#event(call, event) };
    },
    createPoll: (call) => ({ poll: this.#poll(call, this.#active(call).polls.create(call.account!.accountId, call.body as Schemas["CreatePollBody"])) }),
    listPolls: (call) => {
      const { items, nextPageToken } = page(this.#viewed(call).polls.list(), call.query);
      return { polls: items.map((poll) => this.#poll(call, poll)), nextPageToken };
    },
    votePoll: (call) => ({ poll: this.#poll(call, this.#active(call).polls.vote(call.path.pollId!, call.account!.accountId, call.body.optionId ?? "")) }),
    closePoll: (call) => {
      const { polls } = this.#viewed(call);
      return { poll: this.#poll(call, polls.close(call.path.pollId!, call.account!.accountId, this.#owns(call))) };
    },
    listEvents: (call) => {
      const { items, nextPageToken } = page(this.#viewed(call).calendar.list(call.query.get("startAfter"), call.query.get("startBefore")), call.query);
      return { events: items.map((e) => this.#event(call, e)), nextPageToken };
    },
    getEvent: (call) => ({ event: this.#event(call, this.#viewed(call).calendar.find(call.path.eventId!)) }),
    updateEvent: (call) => {
      const { calendar } = this.#active(call);
      return { event: this.#event(call, calendar.update(call.path.eventId!, call.account!.accountId, this.#owns(call), call.body as Schemas["UpdateEventBody"])) };
    },
    cancelEvent: (call) => ({ event: this.#event(call, this.#viewed(call).calendar.cancel(call.path.eventId!, call.account!.accountId, this.#owns(call))) }),
    callOrNotify: (call) => {
      const group = this.#active(call);
      const eventId = call.path.eventId!;
      const kind = group.calendar.trigger(eventId, call.account!.accountId, this.#owns(call), call.body as Schemas["CallOrNotifyBody"]);
      return { callId: kind && group.calls.start(call.account!.accountId, kind, memberIds(group), eventId).callId };
    },
    setRsvp: (call) => ({ rsvp: this.#active(call).calendar.answer(call.path.eventId!, call.account!.accountId, call.body.answer as Schemas["RsvpAnswer"]) }),
    getCircleDay: (call) => {
      const group = this.#viewed(call);
      return { day: group.calendar.day(call.path.eventId!, memberIds(group)) };
    },
    setJourney: (call) => {
      requireKey(call);
      const group = this.#active(call);
      group.calendar.go(call.path.eventId!, call.account!.accountId, call.body.step as Schemas["JourneyStep"]);
      return { day: group.calendar.day(call.path.eventId!, memberIds(group)) };
    },
    listRsvps: (call) => {
      const group = this.#viewed(call);
      const { items, nextPageToken } = page(group.calendar.answers(call.path.eventId!, memberIds(group)), call.query);
      return { rsvps: items, nextPageToken };
    },
    createReport: ({ account, body }) => {
      const { subject, subjectId = "", groupId = "", category, details = "" } = body as Schemas["CreateReportBody"];
      const group = this.#groupOf({ account, path: { groupId } } as unknown as Call); // In every state of the group.
      if (!subject || !category || details.length > 2000 || (subject === "REPORT_SUBJECT_GROUP" && subjectId !== groupId)) throw invalid("The report is not valid");
      if (subject === "REPORT_SUBJECT_ACCOUNT" && subjectId === account!.accountId) throw invalid("You cannot report yourself");
      if (subject === "REPORT_SUBJECT_ACCOUNT" && !memberIds(group).has(subjectId) && !group.former.has(subjectId)) throw new Refusal(404, "NOT_A_MEMBER");
      const report: Schemas["Report"] = {
        reportId: randomUUID(), subject, subjectId, groupId, category, details, reporterAccountId: account!.accountId, status: "REPORT_STATUS_OPEN", resolution: "", createTime: later(0),
      };
      this.#reports.push(report);
      return { report };
    },
    // Notification keeps the message only while the call rings for this person.
    listNotifications: ({ account, query }) => {
      const ringing = [...this.#groups.values()].flatMap(({ value, calls }) => calls.calls
        .filter((c) => c.status !== "CALL_STATUS_ENDED" && c.participants.some((p) => p.accountId === account!.accountId && p.status === "PARTICIPANT_STATUS_RINGING"))
        .map((c): Schemas["Notification"] => ({
          notificationId: c.callId, kind: "NOTIFICATION_KIND_INCOMING_CALL", title: "Incoming call", body: "A group is calling you.",
          data: { group_id: value.groupId, call_id: c.callId }, read: false, createTime: c.startTime,
        })));
      const { items, nextPageToken } = page(ringing, query);
      return { notifications: items, unreadCount: ringing.length, nextPageToken };
    },
    startCall: (call) => {
      const group = this.#active(call);
      return { call: group.calls.start(call.account!.accountId, call.body.kind, memberIds(group)) };
    },
    listCalls: (call) => {
      const status = call.query.get("status");
      const { items, nextPageToken } = page(this.#viewed(call).calls.calls.filter((c) => !status || c.status === status), call.query);
      return { calls: items, nextPageToken };
    },
    getCall: (call) => ({ call: this.#viewed(call).calls.find(call.path.callId!) }),
    joinCall: (call) => this.#active(call).calls.join(call.path.callId!, call.account!.accountId),
    endCall: (call) => ({ call: this.#viewed(call).calls.end(call.path.callId!, call.account!.accountId, this.#owns(call)) }),
    // The next three never ask Group.
    declineCall: ({ account, path }) => { this.#callsOf(path).decline(path.callId!, account!.accountId); return {}; },
    leaveCall: ({ account, path }) => { this.#callsOf(path).leave(path.callId!, account!.accountId); return {}; },
    setMediaState: ({ account, path, body }) => ({ participant: this.#callsOf(path).setMedia(path.callId!, account!.accountId, body as Schemas["SetMediaStateBody"]) }),
    startSharing: (call) => ({ session: this.#active(call).places.start(call.account!.accountId, call.body as Schemas["StartSharingBody"]) }),
    listMySharing: ({ account }) => ({
      sessions: [...this.#groups.values()].flatMap(({ places }) => places.active().map((s) => s.value)).filter((s) => s.accountId === account!.accountId),
    }),
    // Always allowed for the person who shares.
    stopSharing: ({ account, path }) => {
      const group = this.#groups.get(path.groupId!);
      if (!group) throw new Refusal(404, "NOT_FOUND");
      return { session: group.places.stop(path.sessionId!, account!.accountId) };
    },
    publishPosition: ({ account, path, body }) => {
      const group = this.#groups.get(path.groupId!);
      if (!group) throw new Refusal(404, "NOT_FOUND");
      return { acceptedSequence: group.places.publish(path.sessionId!, account!.accountId, body as Schemas["PublishPositionBody"]) };
    },
    getLiveLocations: (call) => ({ locations: this.#active(call).places.live() }),
    createPin: (call) => ({ pin: this.#active(call).places.addPin(call.account!.accountId, call.body as Schemas["CreatePinBody"]) }),
    listPins: (call) => ({ pins: this.#viewed(call).places.current() }),
    deletePin: ({ account, path }) => {
      this.#groups.get(path.groupId!)?.places.deletePin(path.pinId!, account!.accountId);
      return {};
    },
    listMyInvitations: ({ account }) => ({
      invitations: [...this.#groups.values()].flatMap((g) => g.invitations)
        .filter((i) => i.value.status === "INVITATION_STATUS_PENDING" && account!.contacts.some((c) => c.verified && c.address === i.address))
        .filter((i) => !this.#blockedBy(account!.accountId).includes(i.value.inviterAccountId))
        .map((i) => i.value),
      nextPageToken: "",
    }),
    resolveInvitation: ({ body }) => {
      const { group, invitation } = this.#usableInvitation(body);
      return { invitation: invitation.value, memberCount: group.value.memberCount };
    },
    acceptInvitation: ({ account, body }) => {
      const { group, invitation } = this.#usableInvitation(body);
      if (group.members.some((m) => m.accountId === account!.accountId)) throw new Refusal(409, "ALREADY_EXISTS", "You are already a member of this group");
      if (group.members.length >= 20) throw new Refusal(429, "GROUP_FULL");
      this.#join(group, account!);
      invitation.value.status = "INVITATION_STATUS_ACCEPTED"; // Links admit one person too.
      return { group: group.value };
    },
    declineInvitation: ({ body }) => {
      const { invitation } = this.#usableInvitation(body);
      invitation.value.status = "INVITATION_STATUS_DECLINED";
      return {};
    },
  };

  #newGroup(owner: Schemas["Account"], body: Body): Group {
    const group: Group = {
      value: {
        groupId: randomUUID(), name: body.name!.trim(), description: body.description ?? "", status: "GROUP_STATUS_PENDING", region: "",
        organizationId: body.organizationId ?? "", ownerAccountId: owner.accountId, memberCount: 1, createTime: later(0), version: "1", colour: "GROUP_COLOUR_UNSPECIFIED", picturePhotoId: "", bannerPhotoId: "",
      },
      members: [{ accountId: owner.accountId, role: "MEMBER_ROLE_OWNER", joinTime: later(0), online: false }],
      former: new Set(),
      invitations: [],
      album: { photos: [], uploads: new Map(), limit: 1_000_000_000, thumbnailsHeld: false },
      ledger: new FakeLedger(""),
      calendar: new FakeCalendar(""),
      places: new FakePlaces(""),
      calls: new FakeCalls(""), chat: [], read: new Map(), polls: new FakePolls(""), folders: [],
    };
    group.ledger = new FakeLedger(group.value.groupId);
    group.calendar = new FakeCalendar(group.value.groupId);
    group.places = new FakePlaces(group.value.groupId);
    group.polls = new FakePolls(group.value.groupId);
    group.calls = new FakeCalls(group.value.groupId, this.#livekit);
    this.#groups.set(group.value.groupId, group);
    return group;
  }

  #join(group: Group, account: Schemas["Account"]): void {
    group.members.push({ accountId: account.accountId, role: "MEMBER_ROLE_MEMBER", joinTime: later(0), online: false });
    group.value.memberCount = group.members.length;
    group.value.status = "GROUP_STATUS_ACTIVE";
    group.value.version = String(Number(group.value.version) + 1);
  }

  /** The person becomes a former member. A group with too few members is restricted. */
  #endMembership(group: Group, accountId: string): void {
    if (!group.members.some((m) => m.accountId === accountId)) throw new Refusal(404, "NOT_A_MEMBER");
    group.members = group.members.filter((m) => m.accountId !== accountId);
    group.former.add(accountId);
    group.places.revoke(accountId);
    group.calls.revoke(accountId);
    group.value.memberCount = group.members.length;
    if (group.members.length < 2 && group.value.status === "GROUP_STATUS_ACTIVE") this.setGroupStatus(group.value.groupId, "GROUP_STATUS_RESTRICTED");
  }

  #newInvitation(group: Group, inviter: Schemas["Account"], address?: string): Invitation {
    const invitation: Invitation = {
      token: randomUUID(),
      address,
      value: {
        invitationId: randomUUID(), groupId: group.value.groupId, groupName: group.value.name, inviterAccountId: inviter.accountId,
        channel: !address ? "INVITATION_CHANNEL_LINK" : address.includes("@") ? "INVITATION_CHANNEL_EMAIL" : "INVITATION_CHANNEL_PHONE", status: "INVITATION_STATUS_PENDING", expireTime: later(72 * HOUR),
        addressHint: !address ? "" : address.includes("@") ? `${address[0]}***@${address.split("@")[1]}` : `${address.slice(0, 3)}***${address.slice(-2)}`, inviterDisplayName: inviter.displayName,
      },
    };
    group.invitations.push(invitation);
    return invitation;
  }

  #nextChange(chat: Schemas["ChatMessage"][]): string {
    return String(Math.max(0, ...chat.map((m) => Number(m.change))) + 1);
  }

  #erase(chat: Schemas["ChatMessage"][], messageId: string): void {
    Object.assign(chat.find((m) => m.messageId === messageId)!, { text: "", photoId: "", quote: undefined, reactions: [], editTime: undefined, deleted: true, change: this.#nextChange(chat) });
  }

  /** A message that this person can see. */
  #message({ chat }: Group, { accountId }: { accountId: string }, messageId: string): Schemas["ChatMessage"] {
    const message = chat.find((m) => m.messageId === messageId && !m.deleted && !this.#blockedBy(accountId).includes(m.accountId));
    if (!message) throw new Refusal(404, "NOT_FOUND", "This message was not found");
    return message;
  }

  /** As this person sees it, with the message it answers as it is now. */
  #shown({ chat }: Group, { accountId }: { accountId: string }, message: Schemas["ChatMessage"]): Schemas["ChatMessage"] {
    const blocked = this.#blockedBy(accountId);
    if (blocked.includes(message.accountId)) return { ...message, text: "", photoId: "", quote: undefined, reactions: [], editTime: undefined, deleted: true, hidden: true };
    const quoted = chat.find((m) => m.messageId === message.quote?.messageId && !m.deleted && !blocked.includes(m.accountId));
    return {
      ...message, quote: message.quote && { messageId: message.quote.messageId, accountId: quoted?.accountId ?? "", text: quoted?.text.slice(0, 200) ?? "", photoId: quoted?.photoId ?? "" },
      reactions: message.reactions.map(({ kind, accountIds }) => ({ kind, accountIds: accountIds.filter((id) => !blocked.includes(id)) })).filter(({ accountIds }) => accountIds.length),
    };
  }

  #react({ chat }: Group, message: Schemas["ChatMessage"], accountId: string, kind: Schemas["ChatReactionKind"] = "CHAT_REACTION_KIND_UNSPECIFIED"): void {
    const others = message.reactions.map((one) => ({ ...one, accountIds: one.accountIds.filter((id) => id !== accountId) }));
    if (kind !== "CHAT_REACTION_KIND_UNSPECIFIED") {
      if (!others.some((one) => one.kind === kind)) others.push({ kind, accountIds: [] });
      others.find((one) => one.kind === kind)!.accountIds.push(accountId);
    }
    Object.assign(message, { reactions: others.filter(({ accountIds }) => accountIds.length), change: this.#nextChange(chat) });
  }

  #say({ chat }: Group, accountId: string, text: string, more: Partial<Schemas["ChatMessage"]> = {}): Schemas["ChatMessage"] {
    const number = this.#nextChange(chat);
    const message: Schemas["ChatMessage"] = { messageId: randomUUID(), sequence: number, change: number, accountId, text, createTime: later(0), deleted: false, hidden: false, reactions: [], photoId: "", ...more };
    chat.push(message);
    return message;
  }

  #blockedBy = (accountId: string): string[] => this.#blocks.get(accountId) ?? [];

  #block(accountId: string, other: string): void {
    this.#blocks.set(accountId, [other, ...this.#blockedBy(accountId).filter((id) => id !== other)]);
  }

  #unread({ chat, read }: Group, accountId: string): number {
    return chat.filter((m) => Number(m.sequence) > (read.get(accountId) ?? 0) && m.accountId !== accountId && !m.deleted && !this.#blockedBy(accountId).includes(m.accountId)).length;
  }

  #poll(call: Call, poll: ReturnType<FakePolls["find"]>): Schemas["Poll"] {
    const group = this.#groupOf(call);
    return group.polls.view(poll, call.account!.accountId, memberIds(group));
  }

  #counted = ({ album }: Group, folder: Schemas["Folder"]): Schemas["Folder"] => ({ ...folder, photoCount: album.photos.filter((p) => p.folderId === folder.folderId).length });

  #freeName({ folders }: Group, wanted: string, but?: string): string {
    const name = wanted.trim();
    if (!name || name.length > 60) throw invalid("name must be 1 to 60 printable characters");
    if (folders.some((f) => f.folderId !== but && f.name.toLowerCase() === name.toLowerCase())) throw new Refusal(409, "ALREADY_EXISTS", "There is already a folder with this name");
    return name;
  }

  #newFolder(group: Group, creatorAccountId: string, name: string): Schemas["Folder"] {
    const folder = { folderId: randomUUID(), groupId: group.value.groupId, name: this.#freeName(group, name), creatorAccountId, photoCount: 0, createTime: later(0) };
    group.folders.push(folder);
    return folder;
  }

  #folderOf(call: Call, folderId: string): Schemas["Folder"] {
    const folder = this.#groupOf(call).folders.find((f) => f.folderId === folderId);
    if (!folder) throw new Refusal(404, "NOT_FOUND", "No such folder");
    return folder;
  }

  #ownFolder(call: Call): Schemas["Folder"] {
    const folder = this.#folderOf(call, call.path.folderId!);
    if (!this.#owns(call) && folder.creatorAccountId !== call.account!.accountId) throw new Refusal(403, "PERMISSION_DENIED");
    return folder;
  }

  /** Its photos stay in the album. */
  #dropFolder(group: Group, folderId: string): void {
    group.folders = group.folders.filter((f) => f.folderId !== folderId);
    for (const photo of group.album.photos) if (photo.folderId === folderId) photo.folderId = "";
  }

  #groupsOf(account: Schemas["Account"]): Group[] {
    return [...this.#groups.values()].filter((g) => g.members.some((m) => m.accountId === account.accountId));
  }

  #groupOf({ account, path }: Call): Group {
    const group = this.#groupsOf(account!).find((g) => g.value.groupId === path.groupId);
    if (!group) throw new Refusal(403, "NOT_A_MEMBER", "You are not a member of this group"); // Unknown groups too.
    return group;
  }

  /** One's own debts can always be settled: after leaving, and in a suspended or closed group. */
  #settling({ account, path }: Call): Group {
    const group = this.#groups.get(path.groupId!);
    if (!group || !(memberIds(group).has(account!.accountId) || group.former.has(account!.accountId))) throw new Refusal(403, "NOT_A_MEMBER");
    return group;
  }

  #nameOf(accountId: string): string {
    return [...this.#accounts.values()].find((a) => a.accountId === accountId && !this.#hiddenProfiles.has(accountId))?.displayName ?? "";
  }

  /** The other person's name, in the caller's own settlements only. */
  #named(settlement: Schemas["Settlement"], { account }: Call): Schemas["Settlement"] {
    const { payerAccountId: payer, payeeAccountId: payee } = settlement;
    const other = payer === account!.accountId ? payee : payee === account!.accountId ? payer : "";
    return { ...settlement, counterpartyDisplayName: this.#nameOf(other) };
  }

  /** The group, for as long as it and its rules allow looking at what is in it. */
  #viewed(call: Call): Group {
    const group = this.#groupOf(call);
    if (group.value.status === "GROUP_STATUS_SUSPENDED") throw new Refusal(422, "GROUP_NOT_ACTIVE");
    return group;
  }

  #active(call: Call): Group {
    const group = this.#viewed(call);
    if (group.value.status !== "GROUP_STATUS_ACTIVE") throw new Refusal(422, "GROUP_NOT_ACTIVE");
    return group;
  }

  #owns(call: Call): boolean {
    return this.#groupOf(call).value.ownerAccountId === call.account!.accountId;
  }

  #event(call: Call, event: ReturnType<FakeCalendar["find"]>): Schemas["Event"] {
    const group = this.#groupOf(call);
    return group.calendar.view(event, call.account!.accountId, memberIds(group));
  }

  #callsOf(path: Record<string, string>): FakeCalls {
    const group = this.#groups.get(path.groupId!);
    if (!group) throw new Refusal(404, "NOT_FOUND", "No such call");
    return group.calls;
  }

  #uploadOf({ account, path }: Call, { album }: Group): { album: Album; upload: Upload } {
    const upload = album.uploads.get(path.uploadId!);
    if (upload?.accountId !== account!.accountId) throw new Refusal(404, "NOT_FOUND", "No such upload");
    return { album, upload };
  }

  #ownedGroup(call: Call): Group {
    const group = this.#groupOf(call);
    if (group.value.status === "GROUP_STATUS_SUSPENDED") throw new Refusal(422, "GROUP_NOT_ACTIVE");
    if (group.value.ownerAccountId !== call.account!.accountId) throw new Refusal(403, "PERMISSION_DENIED");
    return group;
  }

  #usableInvitation({ token, invitationId }: Body): { group: Group; invitation: Invitation } {
    for (const group of this.#groups.values()) {
      const invitation = group.invitations.find((i) => (token ? i.token === token : i.value.invitationId === invitationId));
      if (!invitation) continue;
      if (invitation.value.status !== "INVITATION_STATUS_PENDING") break;
      if (new Date(invitation.value.expireTime!) < new Date()) throw new Refusal(422, "INVITATION_EXPIRED");
      return { group, invitation };
    }
    throw new Refusal(422, "INVITATION_INVALID");
  }
}

const memberIds = (group: Group) => new Set(group.members.map((m) => m.accountId));
function requireKey({ key }: Call): void {
  if (!key) throw new Refusal(400, "IDEMPOTENCY_KEY_REQUIRED");
}
const reservedBytes = (album: Album) => [...album.uploads.values()].reduce((sum, u) => sum + (u.state === "pending" ? u.byteSize : 0), 0);
const usedBytes = (album: Album) => album.photos.reduce((sum, photo) => sum + Number(photo.byteSize), 0);

const isWithin = (time: string | undefined, query: URLSearchParams, name: string) => {
  const [after, before] = [query.get(`${name}After`), query.get(`${name}Before`)];
  return (!after || Date.parse(time!) >= Date.parse(after)) && (!before || Date.parse(time!) < Date.parse(before));
};

function page<T>(items: T[], query: URLSearchParams): { items: T[]; nextPageToken: string } {
  const start = Number(query.get("pageToken") || 0);
  const end = start + (Number(query.get("pageSize")) || 20);
  return { items: items.slice(start, end), nextPageToken: end < items.length ? String(end) : "" };
}
