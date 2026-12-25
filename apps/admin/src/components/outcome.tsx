"use client";

import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";

const Context = createContext<(text: string) => void>(() => undefined);

/** Says that something was done, and loads the page's data again. */
export const useOutcome = () => useContext(Context);

/** Around a page with actions. The button that was pressed may be gone afterwards, so the focus goes to the sentence about it. */
export function Outcome({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [outcome, setOutcome] = useState<{ text: string }>();
  const note = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (outcome) note.current?.focus(); }, [outcome]);
  return (
    <Context value={(text) => { setOutcome({ text }); router.refresh(); }}>
      {outcome && <p ref={note} role="status" tabIndex={-1} className="mb-4 rounded-md bg-tint px-4 py-3 break-words">{outcome.text}</p>}
      {children}
    </Context>
  );
}
