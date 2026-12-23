"use client";

import { Button, PageHeader } from "@/components/ui";

export default function ErrorPage({ retry }: { error: Error; retry: () => void }) {
  return (
    <>
      <PageHeader title="Something went wrong">CircleUp may be temporarily unavailable. Your data is safe.</PageHeader>
      <Button onClick={() => retry()}>Try again</Button>
    </>
  );
}
