import type { Change } from "@/lib/rules";

export function ChangeList({ changes }: { changes: readonly Change[] }) {
  return <ul className="list-disc pl-5">{changes.map((c) => <li key={c.key}>{c.label}: from {c.before} to <strong className="font-medium">{c.after}</strong></li>)}</ul>;
}
