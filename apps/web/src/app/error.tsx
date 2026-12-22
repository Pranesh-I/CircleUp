"use client";

import { Button, PageHeader } from "@/components/ui";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <>
      <PageHeader title="Something went wrong">CircleUp may be temporarily unavailable. Your data is safe.</PageHeader>
      <Button onClick={() => reset()}>Try again</Button>
    </>
  );
}
