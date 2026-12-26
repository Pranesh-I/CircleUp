/** What a person chooses for this browser. It is kept in a cookie, so that the server can already draw the page that way. It says nothing about the person. */
export const LOOK_COOKIE = "circleup_look";
export const WALLPAPERS = [["campfire", "Campfire"], ["circles", "Circles"], ["city", "City night"], ["none", "No wallpaper"]] as const;
export type Wallpaper = (typeof WALLPAPERS)[number][0];
export interface Look { wallpaper: Wallpaper; isMenuNarrow: boolean }

/** Anything that this version does not know becomes the usual value. */
export function readLook(text: string | undefined): Look {
  const [wallpaper, menu] = (text ?? "").split(".");
  return { wallpaper: WALLPAPERS.find(([name]) => name === wallpaper)?.[0] ?? "campfire", isMenuNarrow: menu === "narrow" };
}

/** In the browser only. */
export function changeLook(change: Partial<Look>): void {
  const now = readLook(new RegExp(`(?:^|; )${LOOK_COOKIE}=([^;]*)`).exec(document.cookie)?.[1]);
  const { wallpaper, isMenuNarrow } = { ...now, ...change };
  document.cookie = `${LOOK_COOKIE}=${wallpaper}.${isMenuNarrow ? "narrow" : "wide"}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

/** Six groups fit on the oval of Home. The arrows move it on by one, and stop at both ends. */
export const ON_OVAL = 6;
export const moveStart = (start: number, step: 1 | -1, count: number) => Math.min(Math.max(0, count - ON_OVAL), Math.max(0, start + step));
