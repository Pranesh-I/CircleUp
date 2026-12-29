import { useRouter } from "expo-router";
import { Button } from "@/ui/parts";
import type { Reported } from "./report";

/** Opens the page for a report. `title` is its heading: "Report Ravi". `spoken` tells several of these buttons apart. */
export function ReportButton({ title, spoken, ...reported }: Reported & { title: string; spoken?: string }) {
  const router = useRouter();
  return <Button kind="ordinary" label="Report" spoken={spoken} onPress={() => router.push({ pathname: "/groups/[groupId]/report", params: { ...reported, title } })} />;
}
