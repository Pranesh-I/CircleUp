import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Groups" };

export default function GroupsPage() {
  return <PageHeader title="Groups" />;
}
