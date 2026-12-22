import { ButtonLink, PageHeader } from "@/components/ui";

export default function NotFound() {
  return (
    <>
      <PageHeader title="Page not found">It may have moved, or you may no longer have access to it.</PageHeader>
      <ButtonLink href="/">Go to the start page</ButtonLink>
    </>
  );
}
