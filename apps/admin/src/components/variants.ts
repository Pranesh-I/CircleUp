const BUTTON = "inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4.5 py-2 text-center font-medium";
export const VARIANTS = {
  primary: `${BUTTON} border border-accent bg-accent text-on-accent hover:bg-[color-mix(in_srgb,var(--accent)_85%,var(--ink))]`,
  secondary: `${BUTTON} border border-field bg-page text-ink hover:bg-tint`,
  danger: `${BUTTON} border border-danger bg-page text-danger hover:bg-danger-tint`,
};
/** Of every variant, while it cannot be used. Not faded: its text must stay readable. */
export const BUSY = `${BUTTON} border border-dashed border-field bg-side text-muted`;
export type Variant = keyof typeof VARIANTS;
