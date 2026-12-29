import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { Sidebar } from "@/components/frame";
import { MENU_COOKIE, THEME_COOKIE } from "@/lib/menu";

/** Only the frame. Each page checks the sign-in and the role itself, with asAdmin: a layout is not rendered again for every page. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const chosen = await cookies();
  return (
    <div className="frame">
      <Sidebar menu={chosen.get(MENU_COOKIE)?.value === "narrow" ? "narrow" : "wide"} isDark={chosen.get(THEME_COOKIE)?.value === "dark"} />
      <main id="main">{children}</main>
    </div>
  );
}
