import type { Schemas } from "./api/client";
import { ApiError } from "./api/errors";

const REASONS: Record<number, string> = {
  1: "Your browser does not allow CircleUp to use your location. Allow it in the browser's settings for this site, then try again.",
  2: "Your device could not find out where it is. Try again, perhaps closer to a window.",
  3: "Your device took too long to find out where it is. Try again.",
};

export const deviceError = (code: number) => new ApiError(400, code === 1 ? "DEVICE_DENIED" : "DEVICE_POSITION", REASONS[code] ?? REASONS[2]!);

export function toPosition({ coords, timestamp }: GeolocationPosition): Schemas["Position"] {
  return { latitude: coords.latitude, longitude: coords.longitude, accuracyMeters: coords.accuracy, captureTime: new Date(timestamp).toISOString() };
}

/** Where this device is now. The browser asks the person first. */
export function currentPosition(): Promise<Schemas["Position"]> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(deviceError(2));
    navigator.geolocation.getCurrentPosition((found) => resolve(toPosition(found)), (error) => reject(deviceError(error.code)), {
      enableHighAccuracy: true, maximumAge: 0, timeout: 20_000,
    });
  });
}

/** About one metre. */
export function formatPlace({ latitude = 0, longitude = 0 }: Schemas["Position"]): string {
  return `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
}
