import type { IconName } from "@/components/icon";

export interface Section { href: string; label: string; icon: IconName; about: string }

/** The menu. A page that is not built yet is not in it. */
export const SECTIONS: readonly Section[] = [
  { href: "/reports", label: "Reports", icon: "flag", about: "Review what members reported, and close it" },
  { href: "/accounts", label: "Accounts", icon: "person", about: "Find somebody, see their status, suspend or reinstate them" },
  { href: "/groups", label: "Groups", icon: "people", about: "Find a group, see its members, suspend or reinstate it" },
  { href: "/organizations", label: "Organizations", icon: "building", about: "Members, administrators and invitations" },
  { href: "/rules", label: "Rules", icon: "rules", about: "Ages, sizes, limits and which features are on" },
  { href: "/audit", label: "Audit log", icon: "log", about: "Who did what, when and why" },
];
