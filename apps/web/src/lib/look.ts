/** What a person chooses for this browser. It is kept in a cookie, so that the server can already draw the page that way. It says nothing about the person. */
export const LOOK_COOKIE = "circleup_look";
export const WALLPAPERS = [["campfire", "Campfire"], ["circles", "Circles"], ["city", "City night"], ["none", "No wallpaper"]] as const;
export type Wallpaper = (typeof WALLPAPERS)[number][0];
export interface Look { wallpaper: Wallpaper; isMenuNarrow: boolean; isDark: boolean }

/** Anything that this version does not know becomes the usual value. */
export function readLook(text: string | undefined): Look {
  const [wallpaper, menu, theme] = (text ?? "").split(".");
  return { wallpaper: WALLPAPERS.find(([name]) => name === wallpaper)?.[0] ?? "campfire", isMenuNarrow: menu === "narrow", isDark: theme === "dark" };
}

/** In the browser only. */
export function changeLook(change: Partial<Look>): void {
  const now = readLook(new RegExp(`(?:^|; )${LOOK_COOKIE}=([^;]*)`).exec(document.cookie)?.[1]);
  const { wallpaper, isMenuNarrow, isDark } = { ...now, ...change };
  document.cookie = `${LOOK_COOKIE}=${wallpaper}.${isMenuNarrow ? "narrow" : "wide"}.${isDark ? "dark" : "light"}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

/** The order in which somebody put their groups, for this browser: the start of each ID. Kept apart, because it is the only long one. */
export const ORDER_COOKIE = "circleup_order";
const MOST_IN_ORDER = 40;
const shortOf = (groupId: string) => groupId.slice(0, 8).toLowerCase();
export const orderText = (groupIds: string[]) => groupIds.slice(0, MOST_IN_ORDER).map(shortOf).join(".");
/** In the browser only. */
export function saveOrder(groupIds: string[]): void {
  document.cookie = `${ORDER_COOKIE}=${orderText(groupIds)}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
/** Groups that were never moved, for example new ones, follow in the order of the server. */
export function inOrder<Group extends { groupId: string }>(groups: Group[], text: string | undefined): Group[] {
  const places = new Map((text ?? "").split(".").map((short, i) => [short, i]));
  const placeOf = ({ groupId }: Group) => places.get(shortOf(groupId)) ?? Infinity;
  return groups.map((group, i) => ({ group, i })).sort((a, b) => { const [x, y] = [placeOf(a.group), placeOf(b.group)]; return x === y ? a.i - b.i : x - y; }).map(({ group }) => group);
}

/** Six groups fit on the oval of Home. The arrows move it on by one, and stop at both ends. */
export const ON_OVAL = 6;
export const moveStart = (start: number, step: 1 | -1, count: number) => Math.min(Math.max(0, count - ON_OVAL), Math.max(0, start + step));
