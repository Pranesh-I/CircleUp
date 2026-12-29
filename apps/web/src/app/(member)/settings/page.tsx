import type { Metadata } from "next";
import { RefreshOnReturn } from "@/components/refresh-on-return";
import { UnblockPerson } from "@/components/unblock-person";
import { Card, Notice, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { currentLook } from "@/server/look";
import { asMember } from "@/server/member";
import { Notifications } from "./notifications";
import { WallpaperChoice } from "./wallpaper-choice";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { preferences, blocked } = await asMember("/settings", async (api) => {
    const [, preferences, blocked] = await Promise.all([
      unwrap(api.GET("/v1/me")),
      // The wallpaper can be chosen without them.
      unwrap(api.GET("/v1/me/notification-preferences")).then((answer) => answer.preferences, () => undefined),
      unwrap(api.GET("/v1/me/blocks")).then(({ accounts }) => accounts, () => undefined),
    ]);
    return { preferences, blocked };
  });
  const { wallpaper } = await currentLook();
  return (
    <>
      <PageHeader title="Settings" />
      <Card title="Home wallpaper"><WallpaperChoice chosen={wallpaper} /></Card>
      <Card title="Notifications">
        {preferences ? <Notifications preferences={preferences} /> : <Notice tone="danger">Your notification choices could not be loaded. Reload the page to try again.</Notice>}
      </Card>
      <Card title="Blocked people">
        {!blocked ? <Notice tone="danger">The people whom you blocked could not be loaded. Reload the page to try again.</Notice> : blocked.length === 0
          ? <p className="text-muted">You have not blocked anybody. You can do that in a chat, in the list of members, or at an invitation.</p>
          : (
            <ul className="divide-y divide-line">
              {blocked.map(({ accountId, displayName }) => (
                <li key={accountId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="min-w-0 font-medium break-words">{displayName || "Unknown person"}</span>
                  <UnblockPerson accountId={accountId} name={displayName || "Unknown person"} />
                </li>
              ))}
            </ul>
          )}
      </Card>
      {/* Saving replaces every choice, so what a phone changed meanwhile must be known. */}
      <RefreshOnReturn />
    </>
  );
}
