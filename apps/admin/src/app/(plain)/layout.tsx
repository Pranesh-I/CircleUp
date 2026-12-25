import type { ReactNode } from "react";
import Link from "@/components/link";

/** For everybody who is not in yet. */
export default function PlainLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="border-b border-line px-4.5 py-2 lg:px-10">
        <Link href="/" className="inline-flex min-h-11 items-center text-[1.375rem] font-extrabold text-accent">CircleUp admin</Link>
      </header>
      <main id="main" className="mx-auto w-full max-w-[72.5rem] px-4.5 pt-6 pb-8 lg:px-10 lg:py-8">{children}</main>
    </>
  );
}
