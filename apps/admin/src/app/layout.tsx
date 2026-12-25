import type { Metadata } from "next";
import localFont from "next/font/local";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { SessionProvider } from "@/components/session";
import { currentSession } from "@/server/session";
import "./globals.css";

const atkinson = localFont({ src: "./fonts/atkinson-hyperlegible-next.woff2", weight: "200 800", variable: "--font-atkinson" });

export const metadata: Metadata = {
  title: { default: "CircleUp admin", template: "%s | CircleUp admin" },
  description: "For the administrators of CircleUp.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // The Content-Security-Policy nonce is per request, so no page can be prerendered.
  await connection();
  const session = await currentSession();
  return (
    <html lang="en" className={atkinson.variable}>
      <body className="min-h-dvh antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-20 focus:bg-page focus:p-3">Skip to content</a>
        <SessionProvider csrfToken={session?.csrfToken ?? ""}>{children}</SessionProvider>
      </body>
    </html>
  );
}
