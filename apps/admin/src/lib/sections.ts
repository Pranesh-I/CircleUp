import type { IconName } from "@/components/icon";

export interface Section { href: string; label: string; icon: IconName }

/** The menu. The pages about organizations are not in it: CircleUp works without them for now (CU-222). */
export const SECTIONS: readonly Section[] = [
  { href: "/start", label: "Overview", icon: "home" },
  { href: "/rules", label: "Rules", icon: "rules" },
  { href: "/accounts", label: "Users", icon: "person" },
  { href: "/groups", label: "Groups", icon: "people" },
  { href: "/reports", label: "Reports", icon: "flag" },
  { href: "/audit", label: "Audit log", icon: "log" },
];
