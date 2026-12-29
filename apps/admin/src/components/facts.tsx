import type { ReactNode } from "react";

/** Names and values. Those without a value are left out. */
export function Facts({ facts }: { facts: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[12rem_1fr] sm:gap-y-3">
      {facts.filter(([, value]) => value).map(([name, value]) => (
        <div key={name} className="contents"><dt className="text-muted">{name}</dt><dd className="mb-2 min-w-0 break-words sm:mb-0">{value}</dd></div>
      ))}
    </dl>
  );
}
