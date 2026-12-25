import { ButtonLink, PageHeader } from "@/components/ui";

export default function NotFound() {
  return (
    <>
      <PageHeader title="Page not found">It does not exist, or it is outside what you administer.</PageHeader>
      <ButtonLink href="/start">Go to the start page</ButtonLink>
    </>
  );
}
