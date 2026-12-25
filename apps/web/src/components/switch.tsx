"use client";

import { useIsReady } from "./button";
import { Icon, type IconName } from "./icon";

/** Works at once. The whole row can be pressed. A screen reader says the state itself, so the word is hidden from it. */
export function Switch({ icon, label, checked, disabled, onChange }: { icon: IconName; label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  const isReady = useIsReady();
  return (
    <label className="flex min-h-14 cursor-pointer items-center gap-3 border-t border-line has-disabled:cursor-default lg:min-w-64">
      <Icon name={icon} />
      <span className="flex-1 font-medium">{label}</span>
      <span aria-hidden="true" className="text-sm text-muted">{checked ? "On" : "Off"}</span>
      <input type="checkbox" role="switch" className="switch" checked={checked} disabled={disabled || !isReady} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}
