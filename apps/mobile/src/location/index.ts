import { randomUUID } from "expo-crypto";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { useSyncExternalStore } from "react";
import { api } from "@/auth";
import { unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { Arrival } from "./arrival";
import type { Position } from "./places";
import { Sharing } from "./sharing";

const TASK = "circleup-location";
const FIND_MS = 20_000;

export const sharing = new Sharing({
  publish: ({ groupId, sessionId }, sequence, position) => unwrap(api.POST("/v1/groups/{groupId}/location/sessions/{sessionId}/positions", {
    params: { path: { groupId, sessionId }, header: withKey(randomUUID()) }, body: { sequence, position },
  })),
  // Stopping twice does no harm, so each attempt may have a key of its own.
  stop: ({ groupId, sessionId }) => unwrap(api.POST("/v1/groups/{groupId}/location/sessions/{sessionId}/stop", {
    params: { path: { groupId, sessionId }, header: withKey(randomUUID()) },
  })),
  startDevice: () => Location.startLocationUpdatesAsync(TASK, {
    accuracy: Location.Accuracy.High, timeInterval: 5_000, distanceInterval: 0,
    foregroundService: {
      notificationTitle: "You share your location", notificationBody: "Open CircleUp to see with whom, or to stop.", notificationColor: "#0a5a66",
      killServiceOnDestroy: true, // Whoever closes the app expects it to be quiet.
    },
  }),
  stopDevice: async () => { if (await Location.hasStartedLocationUpdatesAsync(TASK)) await Location.stopLocationUpdatesAsync(TASK); },
});
export const arrival = new Arrival({
  isSending: (sessionId) => sharing.state.sending.has(sessionId),
  arrive: ({ groupId, eventId }) => unwrap(api.PUT("/v1/groups/{groupId}/events/{eventId}/journey", {
    params: { path: { groupId, eventId }, header: withKey(randomUUID()) }, body: { step: "JOURNEY_STEP_ARRIVED" },
  })),
  stop: (sessionId) => sharing.stop(sessionId),
});
/** Whoever has arrived, or is not going, need not be followed any more. */
export const stopIn = (groupId: string) => Promise.all(sharing.state.sharing.filter((one) => one.groupId === groupId).map((one) => sharing.stop(one.sessionId)));
export const useSharing = () => useSyncExternalStore(sharing.subscribe, () => sharing.state);

TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(TASK, async ({ data, error }) => {
  const latest = data?.locations?.at(-1);
  if (error) sharing.fail();
  else if (latest) {
    const position = toPosition(latest);
    sharing.take(position);
    await arrival.take(position);
  }
});

const toPosition = ({ coords, timestamp }: Location.LocationObject): Position => ({
  latitude: coords.latitude, longitude: coords.longitude, accuracyMeters: coords.accuracy ?? 0, captureTime: new Date(timestamp).toISOString(),
});

/** Where this phone is now. Android asks the person first. */
export async function currentPosition(): Promise<Position> {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) throw new ApiError(400, "DEVICE_DENIED", "CircleUp may not use your location. Allow it in the phone's settings for CircleUp, then try again.");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return toPosition(await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("too slow")), FIND_MS); }),
    ]));
  } catch {
    throw new ApiError(400, "DEVICE_POSITION", "Your phone could not find out where it is. Check that its location is switched on, and try again, perhaps closer to a window.");
  } finally {
    clearTimeout(timer);
  }
}

/** Where this person shares now, from any device. */
export async function loadSharing(): Promise<void> {
  const { sessions } = await unwrap(api.GET("/v1/me/location/sessions"));
  sharing.know(await Promise.all(sessions.map(async ({ sessionId, groupId, expireTime }) => {
    const name = await unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })).then(({ group }) => group?.name, () => undefined);
    return { sessionId, groupId, groupName: name ?? "a group", expireTime: expireTime ?? "" };
  })));
}
