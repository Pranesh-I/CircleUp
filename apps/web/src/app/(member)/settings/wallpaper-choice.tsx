"use client";

import { useState } from "react";
import { useIsReady } from "@/components/button";
import { changeLook, type Wallpaper, WALLPAPERS } from "@/lib/look";

/** Counts at once, and in this browser only. */
export function WallpaperChoice({ chosen: before }: { chosen: Wallpaper }) {
  const [chosen, setChosen] = useState(before);
  const isReady = useIsReady();
  return (
    <fieldset disabled={!isReady}>
      <legend className="mb-3 text-muted">Shown behind your groups on Home, in this browser. Only you see it.</legend>
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {WALLPAPERS.map(([name, label]) => (
          <label key={name} className={`wallpaper-choice wallpaper-${name}`}>
            <input type="radio" name="wallpaper" value={name} checked={chosen === name} onChange={() => { changeLook({ wallpaper: name }); setChosen(name); }} />
            <span>{label}{chosen === name ? ", in use" : ""}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
