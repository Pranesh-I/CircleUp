import type { LocalParticipant, Participant, RemoteParticipant, Room, Track } from "livekit-client";
import { ApiError } from "./api/errors";

/** Somebody who is in the call now. */
export interface Person {
  accountId: string;
  isMe: boolean;
  isSpeaking: boolean;
  hasMicrophone: boolean;
  /** Not one's own. */
  sound?: Track;
  /** Only while the camera is on. */
  picture?: Track;
}
export interface CallView { isReconnecting: boolean; canHear: boolean; microphone: boolean; camera: boolean; people: Person[] }
/** Why it stopped, other than by leaving. */
export type Ending = "over" | "removed" | "elsewhere" | "lost";
export type Device = "microphone" | "camera";
export type DeviceProblem = "blocked" | "missing" | "failed";

/** Call names people `<account ID>_<seat ID>`. The account ID may contain an underscore. */
export const accountOf = (identity: string) => identity.slice(0, Math.max(0, identity.lastIndexOf("_")));

/** The API's address must be the configured one: scheme, host and port, and nothing else. */
export function isLiveKit(serverUrl: string, origin: string): boolean {
  try {
    const { origin: found, pathname, search, hash, username, password } = new URL(serverUrl);
    return found === origin && pathname === "/" && !search && !hash && !username && !password;
  } catch {
    return false;
  }
}

let guarded = false;
/**
 * After a failed connection LiveKit's library repeats the token in a web request to /validate, and for LiveKit Cloud it also asks for other
 * servers with it. The security policy allows only the wss address, which stops this in Chromium. But the standard lets browsers accept
 * https there too, and a browser prints what it blocked, with the token, to its console. So such a request never gets as far as the browser.
 */
export function refuseWebRequestsTo(origin: string): void {
  if (guarded) return;
  guarded = true;
  const { host } = new URL(origin);
  const original = window.fetch;
  window.fetch = (input, init) => {
    const target = new URL(input instanceof Request ? input.url : input, window.location.href);
    return target.host === host ? Promise.reject(new TypeError("Refused")) : original.call(window, input, init);
  };
}

function problemOf(error: unknown): DeviceProblem {
  const name = error instanceof Error ? error.name : "";
  return name === "NotAllowedError" || name === "SecurityError" ? "blocked" : name === "NotFoundError" || name === "OverconstrainedError" ? "missing" : "failed";
}

/**
 * One stay in one call. The token is only passed through to the address of LiveKit's WebSocket: it is not kept here, and nothing that
 * the library says about a failure is passed on or logged, because it could contain it.
 */
export class CallConnection {
  readonly #origin: string;
  readonly #onChange: (view: CallView) => void;
  readonly #onEnd: (ending: Ending) => void;
  #room?: Room;
  #isIn = false;
  #isClosed = false;

  constructor(origin: string, onChange: (view: CallView) => void, onEnd: (ending: Ending) => void) {
    this.#origin = origin;
    this.#onChange = onChange;
    this.#onEnd = onEnd;
  }

  async open(serverUrl: string, token: string): Promise<void> {
    if (!isLiveKit(serverUrl, this.#origin)) throw new ApiError(422, "CALL_SERVER_UNKNOWN", "Unexpected call server");
    refuseWebRequestsTo(this.#origin);
    try {
      const { DisconnectReason, Room, RoomEvent, setLogLevel } = await import("livekit-client");
      setLogLevel("silent");
      if (this.#isClosed) return;
      // A microphone that is off is released, so that the browser's own sign for it goes out too.
      const room = new Room({ adaptiveStream: true, dynacast: true, publishDefaults: { stopMicTrackOnMute: true } });
      this.#room = room;
      const tell = () => this.#tell();
      for (const event of [
        RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted,
        RoomEvent.TrackUnmuted, RoomEvent.TrackPublished, RoomEvent.TrackUnpublished, RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished,
        RoomEvent.ActiveSpeakersChanged, RoomEvent.AudioPlaybackStatusChanged, RoomEvent.ConnectionStateChanged,
      ] as const) room.on(event, tell);
      room.on(RoomEvent.Disconnected, (reason) => {
        if (!this.#isIn || this.#isClosed) return;
        this.#isClosed = true;
        this.#onEnd(reason === DisconnectReason.ROOM_DELETED || reason === DisconnectReason.ROOM_CLOSED ? "over"
          : reason === DisconnectReason.PARTICIPANT_REMOVED ? "removed" : reason === DisconnectReason.DUPLICATE_IDENTITY ? "elsewhere" : "lost");
      });
      await room.connect(this.#origin, token);
      if (this.#isClosed) return void room.disconnect();
      this.#isIn = true;
      this.#tell();
    } catch {
      this.close();
      throw new ApiError(422, "CALL_NOT_CONNECTED", "Not connected");
    }
  }

  /** Undefined if it worked. */
  async turn(device: Device, isOn: boolean): Promise<DeviceProblem | undefined> {
    const me = this.#room?.localParticipant;
    if (!me || this.#isClosed) return undefined;
    try {
      if (isOn && !me.getTrackPublication(device as Track.Source)) {
        // First the device, then the call: otherwise a refusal also leaves an error behind inside the library.
        const { createLocalAudioTrack, createLocalVideoTrack } = await import("livekit-client");
        const track = await (device === "microphone" ? createLocalAudioTrack() : createLocalVideoTrack());
        if (this.#isClosed) track.stop();
        else await me.publishTrack(track);
      } else await (device === "microphone" ? me.setMicrophoneEnabled(isOn) : me.setCameraEnabled(isOn));
      return undefined;
    } catch (error) {
      return problemOf(error);
    } finally {
      this.#tell();
    }
  }

  /** Browsers may ask for a click before a page makes a sound. */
  startSound(): void {
    this.#room?.startAudio().catch(() => undefined);
  }

  /** Microphone, camera and sound stop at once. */
  close(): void {
    this.#isClosed = true;
    this.#room?.disconnect().catch(() => undefined);
  }

  #tell(): void {
    const room = this.#room;
    if (!room || !this.#isIn || this.#isClosed) return;
    const me = room.localParticipant;
    // Somebody who has just come back may still be there with the seat from before. The later one counts.
    const others = new Map<string, RemoteParticipant>();
    for (const other of [...room.remoteParticipants.values()].sort((a, b) => (a.joinedAt?.getTime() ?? 0) - (b.joinedAt?.getTime() ?? 0))) others.set(accountOf(other.identity), other);
    others.delete(accountOf(me.identity));
    this.#onChange({
      isReconnecting: room.state !== "connected", canHear: room.canPlaybackAudio, microphone: me.isMicrophoneEnabled, camera: me.isCameraEnabled,
      people: [describe(me, true), ...[...others.values()].map((one) => describe(one, false))],
    });
  }
}

function describe(person: LocalParticipant | RemoteParticipant, isMe: boolean): Person {
  const track = (source: "microphone" | "camera") => {
    const publication = (person as Participant).getTrackPublication(source as Track.Source);
    return publication && !publication.isMuted ? publication.track : undefined;
  };
  return {
    accountId: accountOf(person.identity), isMe, isSpeaking: person.isSpeaking && person.isMicrophoneEnabled, hasMicrophone: person.isMicrophoneEnabled,
    sound: isMe ? undefined : track("microphone"), picture: track("camera"),
  };
}
