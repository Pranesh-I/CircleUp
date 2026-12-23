import { ButtonLink, HardLink, PageHeader } from "@/components/ui";
import { loginHref } from "@/lib/return-to";
import { currentSession } from "@/server/session";

export default async function HomePage() {
  const session = await currentSession();
  return (
    <>
      <PageHeader title="Keep your circle in one place">
        Plan, share and settle up with a small private group. CircleUp is open by invitation to people aged 18 and over.
      </PageHeader>
      {session ? <ButtonLink href="/groups">Go to your groups</ButtonLink> : <HardLink href={loginHref("/groups")}>Sign in</HardLink>}
    </>
  );
}
