import { countNew } from "@/lib/chat";

/** How many messages somebody has not seen. Nothing when there are none. */
export function Unread({ count }: { count: number | undefined }) {
  if (!count) return null;
  return <>{" "}<span className="unread"><span aria-hidden="true">{count > 99 ? "99+" : count}</span><span className="sr-only">{countNew(count)}</span></span></>;
}
