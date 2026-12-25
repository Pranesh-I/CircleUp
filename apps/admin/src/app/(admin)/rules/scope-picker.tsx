"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, SelectField } from "@/components/ui";
import type { ScopeKind } from "@/lib/rules";

const KINDS: [ScopeKind, string][] = [["REGION", "Regions"], ["ORGANIZATION", "Organizations"]];

/** With a button: a page that changes while somebody walks through the list with the keyboard would be a surprise. */
export function ScopePicker({ choices, chosen }: { choices: { href: string; name: string; kind: ScopeKind }[]; chosen: string }) {
  const router = useRouter();
  const [href, setHref] = useState(chosen);
  const options = (kind: ScopeKind) => choices.filter((c) => c.kind === kind).map((c) => <option key={c.href} value={c.href}>{c.name}</option>);
  return (
    <form className="mb-6 flex max-w-140 flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); router.push(href); }}>
      <div className="min-w-0 flex-1 basis-60 *:mb-0">
        <SelectField name="scope" label="Show the rules for" value={href} onChange={(event) => setHref(event.target.value)}>
          {options("GLOBAL")}
          {KINDS.map(([kind, label]) => (choices.some((c) => c.kind === kind) ? <optgroup key={kind} label={label}>{options(kind)}</optgroup> : null))}
        </SelectField>
      </div>
      <Button type="submit" variant="secondary">Show</Button>
    </form>
  );
}
