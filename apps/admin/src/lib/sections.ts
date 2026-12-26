import type { IconName } from "@/components/icon";

export interface Section { href: string; label: string; icon: IconName }

/** The menu. A page that is not built yet is not in it. */
export const SECTIONS: readonly Section[] = [
  { href: "/start", label: "Overview", icon: "home" },
  { href: "/rules", label: "Rules", icon: "rules" },
  { href: "/accounts", label: "Users", icon: "person" },
  { href: "/groups", label: "Groups", icon: "people" },
  { href: "/reports", label: "Reports", icon: "flag" },
  { href: "/organizations", label: "Organizations", icon: "building" },
  { href: "/audit", label: "Audit log", icon: "log" },
];
