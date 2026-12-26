"use client";

import { type ButtonHTMLAttributes, useSyncExternalStore } from "react";
import { BUSY, type Variant, VARIANTS } from "./variants";

export type { Variant };

const never = () => () => undefined;

/** False in the server's HTML, and until this page's JavaScript runs. */
export function useIsReady(): boolean {
  return useSyncExternalStore(never, () => true, () => false);
}

/**
 * Disabled until it works. Before that, a browser would submit the form by itself: what was entered would be lost,
 * and would be in the address. A disabled submit button also stops the Enter key. It does not look different for this short time.
 */
export function Button({ variant = "primary", type = "button", disabled, className, isWorking, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; /** It was pressed, and there is no answer yet. */ isWorking?: boolean }) {
  const isReady = useIsReady();
  return <button type={type} disabled={disabled || !isReady} className={`press ${className ?? (disabled ? BUSY : VARIANTS[variant])} ${isWorking ? "is-working" : ""}`} {...props} />;
}
