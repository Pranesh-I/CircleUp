"use client";

import { createContext, type ReactNode, useContext } from "react";

const CsrfToken = createContext("");

/** Gives client components the session's CSRF token. It is useless without the HttpOnly cookie. */
export function SessionProvider({ csrfToken, children }: { csrfToken: string; children: ReactNode }) {
  return <CsrfToken value={csrfToken}>{children}</CsrfToken>;
}

export function useCsrfToken(): string {
  return useContext(CsrfToken);
}
