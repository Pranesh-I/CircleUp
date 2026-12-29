import type { Metadata } from "next";
import localFont from "next/font/local";
import { cookies } from "next/headers";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { SessionProvider } from "@/components/session";
import { MENU_COOKIE, THEME_COOKIE } from "@/lib/menu";
import { currentSession } from "@/server/session";
import "./globals.css";

const inter = localFont({ src: "./fonts/inter-latin.woff2", weight: "100 900", variable: "--font-inter" });
/** Headings and numbers. */
const baloo = localFont({ src: "./fonts/baloo-2-latin.woff2", weight: "400 800", variable: "--font-baloo" });

export const metadata: Metadata = {
  title: { default: "CircleUp admin", template: "%s | CircleUp admin" },
  description: "For the administrators of CircleUp.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // The Content-Security-Policy nonce is per request, so no page can be prerendered.
  await connection();
  const [session, chosen] = await Promise.all([currentSession(), cookies()]);
  return (
    <html lang="en" data-menu={chosen.get(MENU_COOKIE)?.value === "narrow" ? "narrow" : "wide"} data-theme={chosen.get(THEME_COOKIE)?.value === "dark" ? "dark" : "light"} className={`${inter.variable} ${baloo.variable}`}>
      <body className="min-h-dvh antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-20 focus:bg-surface focus:p-3">Skip to content</a>
        <SessionProvider csrfToken={session?.csrfToken ?? ""}>{children}</SessionProvider>
      </body>
    </html>
  );
}
