import type { Label } from "@/lib/labels";

export function Status({ text, isBad }: Label) {
  return <span className={`inline-block rounded-sm px-2.5 py-0.5 text-[0.9375rem] leading-5.5 font-medium whitespace-nowrap ${isBad ? "bg-danger-tint text-danger" : "bg-tint text-ink"}`}>{text}</span>;
}
