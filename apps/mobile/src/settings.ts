import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";
import type { WallpaperName } from "@/ui/wallpaper";

/** What a person chooses for this phone. It is kept on the phone only, and is the same for everybody who signs in on it. */
export type CallPosition = "left" | "centre" | "right" | "huge";
export interface Settings { wallpaper: WallpaperName; callPosition: CallPosition; isDark: boolean; /** The start of the ID of each group, as somebody put them. Empty until then. */ order: string[] }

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
    isDark: found.isDark === true,
    order: Array.isArray(found.order) ? found.order.filter((one) => typeof one === "string").slice(0, MOST_IN_ORDER) : [],
  };
}

/** The place that keeps the settings holds about 2,000 letters. */
const MOST_IN_ORDER = 40;
const shortOf = (groupId: string) => groupId.slice(0, 8).toLowerCase();
export const orderOf = (groupIds: string[]) => groupIds.slice(0, MOST_IN_ORDER).map(shortOf);
/** Groups that were never moved, for example new ones, follow in the order of the server. */
export function inOrder<Group extends { groupId: string }>(groups: Group[], order: string[]): Group[] {
  const placeOf = ({ groupId }: Group) => { const at = order.indexOf(shortOf(groupId)); return at < 0 ? order.length : at; };
  return groups.map((group, i) => ({ group, i })).sort((a, b) => placeOf(a.group) - placeOf(b.group) || a.i - b.i).map(({ group }) => group);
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
