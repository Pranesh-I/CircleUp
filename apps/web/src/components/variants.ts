const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-md px-4 py-2 font-medium";
export const VARIANTS = {
  primary: `${BUTTON} bg-accent text-on-accent hover:opacity-90`,
  secondary: `${BUTTON} border border-line bg-surface text-ink hover:bg-tint`,
  danger: `${BUTTON} border border-danger bg-surface text-danger hover:bg-danger-tint`,
};
export type Variant = keyof typeof VARIANTS;
