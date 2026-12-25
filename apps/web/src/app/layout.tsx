import type { Metadata } from "next";
import localFont from "next/font/local";
import { connection } from "next/server";
import { type ReactNode, Suspense } from "react";
import Link from "@/components/link";
import { MyGroups } from "@/components/my-groups";
import { MySharing } from "@/components/my-sharing";
import { GroupNavigation, MainNavigation } from "@/components/navigation";
import { SessionProvider } from "@/components/session";
import { SharingProvider } from "@/components/sharing";
import { SignOutButton } from "@/components/sign-out-button";
import { config } from "@/server/config";
import { currentSession } from "@/server/session";
import "./globals.css";

const atkinson = localFont({ src: "./fonts/atkinson-hyperlegible-next.woff2", weight: "200 800", variable: "--font-atkinson" });

export const metadata: Metadata = {
  title: { default: "CircleUp", template: "%s | CircleUp" },
  description: "Private groups for people who already know each other.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // The Content-Security-Policy nonce is per request, so no page can be prerendered.
  await connection();
  const session = await currentSession();
  return (
    <html lang="en" className={atkinson.variable}>
      <body className="min-h-dvh antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-20 focus:bg-page focus:p-3">Skip to content</a>
        <SessionProvider csrfToken={session?.csrfToken ?? ""}>
          <SharingProvider>
            <div className={session ? "lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)] lg:bg-[linear-gradient(to_right,var(--side)_15.5rem,transparent_0)]" : undefined}>
              <header className={`flex items-center justify-between gap-3 px-4.5 py-2 max-lg:border-b max-lg:border-line ${session ? "bg-side lg:sticky lg:top-0 lg:h-dvh lg:flex-col lg:items-stretch lg:justify-start lg:gap-1 lg:px-3.5 lg:py-5" : "border-b border-line lg:px-10"}`}>
                <Link href="/" className="inline-flex min-h-11 items-center text-[1.375rem] font-extrabold text-accent lg:px-3">CircleUp</Link>
                {session && (
                  <>
                    <Suspense fallback={<GroupNavigation hasCalls={!!config().livekitOrigin} />}><MyGroups sessionId={session.id} /></Suspense>
                    <MainNavigation />
                    <div className="lg:order-3 lg:mt-2 lg:px-3"><SignOutButton /></div>
                  </>
                )}
              </header>
              <main id="main" className={`mx-auto w-full max-w-[72.5rem] px-4.5 pt-6 lg:px-10 lg:py-8 ${session ? "max-lg:pb-28" : "pb-8"}`}>{children}</main>
            </div>
            {session && <Suspense fallback={null}><MySharing sessionId={session.id} /></Suspense>}
          </SharingProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
