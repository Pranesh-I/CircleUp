import { Face } from "./face";
import Link from "./link";

/** Somebody's face and name, leading to their account when this administrator may open it. */
export function Person({ accountId, name, isOpen = true, note }: { accountId: string; name: string; isOpen?: boolean; note?: string }) {
  return (
    <span className="flex min-h-11 items-center gap-3">
      <Face name={name} />
      <span className="min-w-0 break-words">{isOpen ? <Link href={`/accounts/${accountId}`} className="inline-flex min-h-11 items-center text-accent underline">{name}</Link> : name}{note && <span className="-mt-2 block pb-1 text-sm font-normal text-muted">{note}</span>}</span>
    </span>
  );
}
