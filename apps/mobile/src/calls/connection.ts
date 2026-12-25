import { AudioSession } from "@livekit/react-native";
import { DisconnectReason, type LocalParticipant, type Participant, type RemoteParticipant, Room, RoomEvent, setLogLevel, type Track, type TrackPublication } from "livekit-client";
import { ApiError } from "@/lib/api/errors";
import { accountOf, isLiveKit } from "./rules";

// The same behaviour as apps/web/src/lib/call-connection.ts, with the phone's sound and pictures.
export interface Picture { participant: Participant; publication: TrackPublication; source: Track.Source }
export interface Person { accountId: string; isMe: boolean; isSpeaking: boolean; hasMicrophone: boolean; picture?: Picture }
export interface CallView { isReconnecting: boolean; microphone: boolean; camera: boolean; people: Person[] }
export type Ending = "over" | "removed" | "elsewhere" | "lost";
export type Device = "microphone" | "camera";

let isGuarded = false;
/** After a failed connection the library repeats the token in a web request to /validate. Such a request never leaves the app. */
function refuseWebRequestsTo(origin: string): void {
  if (isGuarded) return;
  isGuarded = true;
  const { host } = new URL(origin);
  const original = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const target = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    return new URL(target).host === host ? Promise.reject(new TypeError("Refused")) : original(input, init);
  };
}

/** One stay in one call. The token is only passed on to LiveKit: never kept, shown or logged. */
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
    setLogLevel("silent"); // Its messages can contain the token.
    try {
      await AudioSession.startAudioSession();
      const room = new Room({ adaptiveStream: { pixelDensity: "screen" }, dynacast: true, publishDefaults: { stopMicTrackOnMute: true } });
      this.#room = room;
      for (const event of [
        RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted,
        RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.ActiveSpeakersChanged, RoomEvent.ConnectionStateChanged,
      ] as const) room.on(event, () => this.#tell());
      room.on(RoomEvent.Disconnected, (reason) => {
        if (!this.#isIn || this.#isClosed) return;
        this.close();
        this.#onEnd(reason === DisconnectReason.ROOM_DELETED || reason === DisconnectReason.ROOM_CLOSED ? "over"
          : reason === DisconnectReason.PARTICIPANT_REMOVED ? "removed" : reason === DisconnectReason.DUPLICATE_IDENTITY ? "elsewhere" : "lost");
      });
      if (this.#isClosed) return this.close();
      await room.connect(this.#origin, token);
      if (this.#isClosed) return void room.disconnect();
      this.#isIn = true;
      this.#tell();
    } catch {
      this.close();
      throw new ApiError(422, "CALL_NOT_CONNECTED", "Not connected");
    }
  }

  /** False if the device could not be turned on, for example because the permission was refused. */
  async turn(device: Device, isOn: boolean): Promise<boolean> {
    const me = this.#room?.localParticipant;
    if (!me || this.#isClosed) return true;
    try {
      await (device === "microphone" ? me.setMicrophoneEnabled(isOn) : me.setCameraEnabled(isOn));
      return true;
    } catch {
      return false;
    } finally {
      this.#tell();
    }
  }

  /** Microphone, camera and sound stop at once. */
  close(): void {
    this.#isClosed = true;
    this.#room?.disconnect().catch(() => undefined);
    AudioSession.stopAudioSession().catch(() => undefined);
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
      isReconnecting: room.state !== "connected", microphone: me.isMicrophoneEnabled, camera: me.isCameraEnabled,
      people: [describe(me, true), ...[...others.values()].map((one) => describe(one, false))],
    });
  }
}

function describe(person: LocalParticipant | RemoteParticipant, isMe: boolean): Person {
  const source = "camera" as Track.Source;
  const publication = person.getTrackPublication(source);
  return {
    accountId: accountOf(person.identity), isMe, isSpeaking: person.isSpeaking && person.isMicrophoneEnabled, hasMicrophone: person.isMicrophoneEnabled,
    picture: publication?.track && !publication.isMuted ? { participant: person, publication, source } : undefined,
  };
}
