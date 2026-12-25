"use client";

import { Button, PageHeader } from "./ui";

export function Failure({ retry }: { error: Error; retry: () => void }) {
  return (
    <>
      <PageHeader title="Something went wrong">This page could not be loaded. CircleUp may be temporarily unavailable. Nothing was changed.</PageHeader>
      <Button onClick={() => retry()}>Try again</Button>
    </>
  );
}
