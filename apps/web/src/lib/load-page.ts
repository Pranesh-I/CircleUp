/** Load a whole page, instead of letting the app change it. Needed on the way into and out of a call, see own-document.ts. */
export function loadPage(path: string): void {
  window.location.assign(new URL(path, window.location.origin));
}
