/** Whether the menu of a wide screen shows only its pictures, in this browser. The server draws the page that way at once. */
export const MENU_COOKIE = "circleup_admin_menu";
export type MenuWidth = "wide" | "narrow";

/** In the browser only. */
export function changeMenu(width: MenuWidth): void {
  document.documentElement.dataset.menu = width;
  document.cookie = `${MENU_COOKIE}=${width}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
