import { faceNumber, initialsOf } from "@/lib/face";
import { Icon } from "./icon";

/** Stands next to the person's name, always. So a screen reader need not read it, and its colour says nothing. */
export function Face({ accountId, name }: { accountId: string; name: string }) {
  const initials = initialsOf(name);
  return <span aria-hidden="true" className={`face face-${initials ? faceNumber(accountId) : 0}`}>{initials || <Icon name="person" />}</span>;
}
