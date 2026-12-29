import { ButtonLink, PageHeader } from "./ui";

export function NotAllowed() {
  return (
    <>
      <PageHeader title="You may not do this">Your administrator role does not cover this page, or it changed a moment ago.</PageHeader>
      <ButtonLink href="/start">See what you administer</ButtonLink>
    </>
  );
}
