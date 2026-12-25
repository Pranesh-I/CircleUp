import type { IconName } from "@/components/icon";

export interface Section { href: string; label: string; icon: IconName; about: string }

/** The menu. A page that is not built yet is not in it. */
export const SECTIONS: readonly Section[] = [
];
