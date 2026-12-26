import type { ReactNode } from "react";
import { Decode } from "./moving-text";

/** The pages before somebody is signed in: the campfire on one side, what to do on the other. */
export function Welcome({ children }: { children: ReactNode }) {
  return (
    <div className="welcome">
      <div className="welcome-picture wallpaper-campfire">
        <p className="font-display text-[3.25rem] leading-14 font-extrabold"><Decode>CircleUp</Decode></p>
        <p className="mt-2 max-w-72 text-lg font-medium">Photos, plans, money and calls. One place for your group.</p>
      </div>
      <div className="welcome-text">{children}</div>
    </div>
  );
}
