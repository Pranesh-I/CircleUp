import type { ReactNode } from "react";
import { Sidebar } from "@/components/frame";

/** Only the frame. Each page checks the sign-in and the role itself, with asAdmin: a layout is not rendered again for every page. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)] lg:bg-[linear-gradient(to_right,var(--side)_15.5rem,transparent_0)]">
      <Sidebar />
      <main id="main" className="mx-auto w-full max-w-[72.5rem] px-4.5 pt-6 pb-8 lg:px-10 lg:py-8">{children}</main>
    </div>
  );
}
