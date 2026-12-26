/** Whether this window is in a call, or on its way into one. Nothing rings over it. The call's page says so. */
let isBusy = false;
export const setInCall = (value: boolean) => { isBusy = value; };
export const isInCall = () => isBusy;

const ACCEPTED = "circleup_accepted_call";

/**
 * Accepting loads the call's own page, which then joins by itself. It is told here and not in the address: a link that somebody sends must
 * never turn on a microphone.
 */
export function rememberAccepted(callId: string): void {
  try {
    sessionStorage.setItem(ACCEPTED, callId);
  } catch {
    // Without storage the page asks once more.
  }
}

/** True once. */
export function takeAccepted(callId: string): boolean {
  try {
    const accepted = sessionStorage.getItem(ACCEPTED);
    sessionStorage.removeItem(ACCEPTED);
    return accepted === callId;
  } catch {
    return false;
  }
}

const EVERY_MS = 3_000;

/** Two soft notes, again and again. Browsers stay silent until the person has used the page once. Returns how to stop it. */
export function startSound(): () => void {
  if (typeof AudioContext === "undefined") return () => undefined;
  const context = new AudioContext();
  const play = () => {
    void context.resume().catch(() => undefined);
    if (context.state !== "running") return;
    for (const [i, frequency] of [659, 523, 659, 523].entries()) {
      const [note, volume, start] = [context.createOscillator(), context.createGain(), context.currentTime + i * 0.3];
      note.frequency.value = frequency;
      volume.gain.setValueAtTime(0, start);
      volume.gain.linearRampToValueAtTime(0.2, start + 0.03);
      volume.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      note.connect(volume).connect(context.destination);
      note.start(start);
      note.stop(start + 0.3);
    }
  };
  context.onstatechange = () => { if (context.state === "running") { context.onstatechange = null; play(); } };
  play();
  const timer = setInterval(play, EVERY_MS);
  return () => {
    clearInterval(timer);
    context.onstatechange = null;
    void context.close();
  };
}
