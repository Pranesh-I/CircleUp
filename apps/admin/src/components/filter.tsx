"use client";

import { useRouter } from "next/navigation";
import { type FormEvent } from "react";
import { withQuery } from "@/lib/return-to";
import { Button, Field, SelectField } from "./ui";

export interface FilterField { name: string; label: string; value: string; hint?: string; /** Without them it is a text to search for. */ options?: { value: string; label: string }[] }

/** What a list shows. It is in the address, so it survives a reload and can be sent to a colleague. Empty choices are left out. */
export function Filter({ path, fields, keep = {}, action = "Show" }: { path: string; fields: readonly FilterField[]; keep?: Record<string, string>; action?: string }) {
  const router = useRouter();
  function show(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const entered = [...new FormData(event.currentTarget)].map(([name, value]) => [name, String(value).trim()] as const).filter(([, value]) => value);
    router.push(withQuery(path, { ...Object.fromEntries(entered), ...keep }));
  }
  return (
    <form role="search" className="mb-6 flex flex-wrap items-end gap-3" onSubmit={show}>
      {fields.map(({ options, value, ...field }) => (
        <div key={field.name} className="min-w-0 flex-1 basis-52 *:mb-0">
          {options
            ? <SelectField {...field} defaultValue={value}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</SelectField>
            : <Field {...field} type="search" defaultValue={value} autoComplete="off" maxLength={100} />}
        </div>
      ))}
      <Button type="submit" variant="secondary">{action}</Button>
    </form>
  );
}
