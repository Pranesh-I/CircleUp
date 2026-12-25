import type { IconName } from "@/components/icon";

export interface Section { href: string; label: string; icon: IconName; about: string }

/** The menu. A page that is not built yet is not in it. */
export const SECTIONS: readonly Section[] = [
  { href: "/rules", label: "Rules", icon: "rules", about: "Ages, sizes, limits and which features are on" },
  { href: "/audit", label: "Audit log", icon: "log", about: "Who did what, when and why" },
];
