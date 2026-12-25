"use client";

import type { ReactNode } from "react";
import { useIsReady } from "./button";
import { Icon, type IconName } from "./icon";

/** Belongs to a form with a button. The whole row can be pressed. A screen reader says the state itself, so the word is hidden from it. */
export function Switch({ id, icon, label, checked, onChange, children }: { id: string; icon: IconName; label: string; checked: boolean; onChange: (on: boolean) => void; children?: ReactNode }) {
  const isReady = useIsReady();
  return (
    <div className="border-t border-line first:border-0">
      <label className="flex min-h-14 cursor-pointer items-center gap-3 has-disabled:cursor-default">
        <Icon name={icon} />
        <span className="flex-1 font-medium">{label}</span>
        <span aria-hidden="true" className="text-sm text-muted">{checked ? "On" : "Off"}</span>
        <input type="checkbox" role="switch" className="switch" aria-describedby={children ? `${id}-extra` : undefined} checked={checked} disabled={!isReady} onChange={(event) => onChange(event.target.checked)} />
      </label>
      {children && <div id={`${id}-extra`} className="pb-3">{children}</div>}
    </div>
  );
}
