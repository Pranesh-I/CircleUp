import { Face } from "./face";
import Link from "./link";

/** Somebody's face and name, leading to their account when this administrator may open it. */
export function Person({ accountId, name, isOpen = true }: { accountId: string; name: string; isOpen?: boolean }) {
  return (
    <span className="flex min-h-11 items-center gap-3">
      <Face accountId={accountId} name={name} />
      <span className="min-w-0 break-words">{isOpen ? <Link href={`/accounts/${accountId}`} className="inline-flex min-h-11 items-center text-accent underline">{name}</Link> : name}</span>
    </span>
  );
}
