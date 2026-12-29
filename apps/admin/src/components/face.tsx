import { initialsOf } from "@/lib/face";
import { Icon } from "./icon";

/** Stands next to the person's name, always. So a screen reader need not read it. */
export function Face({ name }: { name: string }) {
  const initials = initialsOf(name);
  return <span aria-hidden="true" className="face">{initials || <Icon name="person" />}</span>;
}
