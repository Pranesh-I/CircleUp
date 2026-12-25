import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";
import type { WallpaperName } from "@/ui/wallpaper";

/** What a person chooses for this phone. It is kept on the phone only, and is the same for everybody who signs in on it. */
export type CallPosition = "left" | "centre" | "right" | "huge";
export interface Settings { wallpaper: WallpaperName; callPosition: CallPosition }

const KEY = "circleup.settings";
const WALLPAPERS: WallpaperName[] = ["campfire", "circles", "city", "none"];
const POSITIONS: CallPosition[] = ["left", "centre", "right", "huge"];

/** Anything that this version does not know becomes the usual value. */
export function readSettings(text: string | null): Settings {
  let found: Partial<Settings> = {};
  try {
    found = (JSON.parse(text ?? "{}") as Partial<Settings> | null) ?? {};
  } catch {
    // Damaged: start again.
  }
  return {
    wallpaper: WALLPAPERS.includes(found.wallpaper!) ? found.wallpaper! : "campfire",
    callPosition: POSITIONS.includes(found.callPosition!) ? found.callPosition! : "centre",
  };
}

let current = readSettings(null);
const listeners = new Set<() => void>();
const set = (next: Settings) => {
  current = next;
  listeners.forEach((tell) => tell());
};
export const loadSettings = () => SecureStore.getItemAsync(KEY).then((text) => set(readSettings(text)), () => undefined);
export function changeSettings(change: Partial<Settings>): void {
  set({ ...current, ...change });
  void SecureStore.setItemAsync(KEY, JSON.stringify(current)).catch(() => undefined); // It still counts until the app is closed.
}
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => { listeners.delete(tell); };
};
export const useSettings = () => useSyncExternalStore(subscribe, () => current);
