import type { ReactNode } from "react";
import Link from "@/components/link";

/** For everybody who is not in yet. */
export default function PlainLayout({ children }: { children: ReactNode }) {
  return (
    <div className="plain">
      <header className="plain-side"><Link href="/" className="brand"><b>CircleUp</b>Admin</Link></header>
      <main id="main">{children}</main>
    </div>
  );
}
