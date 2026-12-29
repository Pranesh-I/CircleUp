import { AccountDeletedNotice } from "@/components/account-deleted";
import { HomeOval } from "@/components/home-oval";
import { RefreshOnReturn } from "@/components/refresh-on-return";
import { ButtonLink, HardLink, PageHeader } from "@/components/ui";
import { Welcome } from "@/components/welcome";
import { unwrap } from "@/lib/api/client";
import { colourOf } from "@/lib/colours";
import { loginHref } from "@/lib/return-to";
import { currentLook, inMyOrder } from "@/server/look";
import { asMember } from "@/server/member";
import { picturesOf } from "@/server/pictures";
import { currentSession } from "@/server/session";
import { loadUnread } from "@/server/unread";

export default async function HomePage() {
  if (!await currentSession()) {
    return (
      <Welcome>
        <AccountDeletedNotice />
        <PageHeader title="Keep your circle in one place">
          Plan, share and settle up with a small private group. CircleUp is open to everybody aged 18 and over.
        </PageHeader>
        <HardLink href={loginHref("/")}>Sign in</HardLink>
        <p className="mt-3 text-muted">New here? Choose “Create an account” on the next page.</p>
      </Welcome>
    );
  }
  const [{ groups }, waiting, unread] = await asMember("/", (api) => Promise.all([
    unwrap(api.GET("/v1/groups", { params: { query: { pageSize: 50 } } })),
    // Home is worth showing without them.
    unwrap(api.GET("/v1/invitations", { params: { query: { pageSize: 20 } } })).then(({ invitations }) => invitations.length, () => 0),
    loadUnread(api),
  ]));
  const { wallpaper } = await currentLook();
  return (
    <div className={`home wallpaper-${wallpaper}`}>
      <HomeOval groups={(await inMyOrder(groups)).map((group) => ({ groupId: group.groupId, name: group.name, colour: colourOf(group), picture: picturesOf(group).picture, unread: unread.get(group.groupId) }))} />
      <RefreshOnReturn />
      {waiting > 0 && (
        <div className="home-invitations">
          <p className="font-medium">{waiting === 1 ? "Somebody invited you to a group." : "You have several invitations to groups."}</p>
          <ButtonLink href="/groups">See invitations</ButtonLink>
        </div>
      )}
    </div>
  );
}
