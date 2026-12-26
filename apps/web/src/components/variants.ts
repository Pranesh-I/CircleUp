const BUTTON = "inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4.5 py-2 text-center font-medium";
export const VARIANTS = {
  primary: `${BUTTON} border border-transparent bg-fill text-on-fill hover:bg-[color-mix(in_srgb,var(--fill)_88%,var(--surface))]`,
  secondary: `${BUTTON} border border-field bg-surface text-ink hover:bg-tint`,
  danger: `${BUTTON} border border-danger bg-surface text-danger hover:bg-danger-tint`,
};
/** Of every variant, while it cannot be used. Not faded: its text must stay readable. */
export const BUSY = `${BUTTON} border border-dashed border-field bg-tint text-muted`;
export type Variant = keyof typeof VARIANTS;
