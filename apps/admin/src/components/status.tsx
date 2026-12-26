import type { Label } from "@/lib/labels";

export function Status({ text, isBad, isGood, isWaiting }: Label) {
  const colours = isBad ? "bg-danger-tint text-danger" : isGood ? "bg-good-tint text-good" : isWaiting ? "bg-warn-tint text-warn" : "bg-tint text-ink";
  return <span className={`inline-block rounded-sm px-2.5 py-0.5 text-sm font-medium whitespace-nowrap ${colours}`}>{text}</span>;
}
