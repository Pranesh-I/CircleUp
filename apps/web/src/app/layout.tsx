import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "CircleUp", template: "%s | CircleUp" },
  description: "Private groups for people who already know each other.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // The Content-Security-Policy nonce is per request, so no page can be prerendered.
  await connection();
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:p-3">Skip to content</a>
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <Link href="/" className="text-lg font-semibold text-accent">CircleUp</Link>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-4xl px-4 py-8">{children}</main>
      </body>
    </html>
  );
}
