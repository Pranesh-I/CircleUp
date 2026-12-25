import type { Metadata } from "next";
import Link from "@/components/link";
import { connection } from "next/server";
import { type ReactNode, Suspense } from "react";
import { MySharing } from "@/components/my-sharing";
import { SessionProvider } from "@/components/session";
import { SharingProvider } from "@/components/sharing";
import { SignOutButton } from "@/components/sign-out-button";
import { currentSession } from "@/server/session";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "CircleUp", template: "%s | CircleUp" },
  description: "Private groups for people who already know each other.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // The Content-Security-Policy nonce is per request, so no page can be prerendered.
  await connection();
  const session = await currentSession();
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:p-3">Skip to content</a>
        <SessionProvider csrfToken={session?.csrfToken ?? ""}>
          <SharingProvider>
            <header className="border-b border-line bg-surface">
              <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3">
                <Link href="/" className="text-lg font-semibold text-accent">CircleUp</Link>
                {session && (
                  <nav aria-label="Main" className="flex flex-wrap items-center gap-5">
                    <Link href="/groups" className="hover:underline">Groups</Link>
                    <Link href="/debts" className="hover:underline">Debts</Link>
                    <Link href="/profile" className="hover:underline">Profile</Link>
                    <SignOutButton />
                  </nav>
                )}
              </div>
            </header>
            <main id="main" className="mx-auto max-w-4xl px-4 py-8">{children}</main>
            {session && <Suspense fallback={null}><MySharing sessionId={session.id} /></Suspense>}
          </SharingProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
