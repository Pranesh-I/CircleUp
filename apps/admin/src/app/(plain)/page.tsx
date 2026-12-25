import { redirect } from "next/navigation";
import { HardLink, PageHeader } from "@/components/ui";
import { loginHref } from "@/lib/return-to";
import { currentSession } from "@/server/session";

export default async function HomePage() {
  if (await currentSession()) redirect("/start");
  return (
    <>
      <PageHeader title="CircleUp administration">
        For administrators of CircleUp and of its organizations. Your groups, photos and expenses are in the member app.
      </PageHeader>
      <HardLink href={loginHref("/start")}>Sign in</HardLink>
    </>
  );
}
