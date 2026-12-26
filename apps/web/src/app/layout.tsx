import type { Metadata } from "next";
import localFont from "next/font/local";
import { connection } from "next/server";
import { type ReactNode, Suspense } from "react";
import { IncomingCall } from "@/components/incoming-call";
import { MySharing } from "@/components/my-sharing";
import { MainNavigation, MenuSwitch } from "@/components/navigation";
import { Presence } from "@/components/presence";
import { SessionProvider } from "@/components/session";
import { SharingProvider } from "@/components/sharing";
import { SignOutButton } from "@/components/sign-out-button";
import { ThemeButton } from "@/components/theme";
import { Toasts } from "@/components/toasts";
import { config } from "@/server/config";
import { currentLook } from "@/server/look";
import { currentSession } from "@/server/session";
import "./globals.css";

const inter = localFont({ src: "./fonts/inter-latin.woff2", weight: "100 900", variable: "--font-inter" });
/** Headings, names of groups and initials. */
const baloo = localFont({ src: "./fonts/baloo-2-latin.woff2", weight: "400 800", variable: "--font-baloo" });

export const metadata: Metadata = {
  title: { default: "CircleUp", template: "%s | CircleUp" },
  description: "Private groups for people who already know each other.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // The Content-Security-Policy nonce is per request, so no page can be prerendered.
  await connection();
  const [session, { isMenuNarrow, isDark }] = await Promise.all([currentSession(), currentLook()]);
  return (
    <html lang="en" data-menu={isMenuNarrow ? "narrow" : "wide"} data-theme={isDark ? "dark" : "light"} className={`${inter.variable} ${baloo.variable}`}>
      <body className="min-h-dvh antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-20 focus:bg-surface focus:p-3">Skip to content</a>
        <SessionProvider csrfToken={session?.csrfToken ?? ""}>
          <SharingProvider>
            <div className={session ? "frame" : undefined}>
              {session && <header className="sidebar"><MenuSwitch isNarrow={isMenuNarrow} /><MainNavigation /><ThemeButton isDark={isDark} /><SignOutButton /></header>}
              <main id="main">{children}</main>
            </div>
            {session && <Suspense fallback={null}><MySharing sessionId={session.id} /></Suspense>}
            {session && <Presence />}
            {session && config().livekitOrigin && <IncomingCall />}
            <Toasts />
          </SharingProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
