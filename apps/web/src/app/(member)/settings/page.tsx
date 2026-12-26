import type { Metadata } from "next";
import { RefreshOnReturn } from "@/components/refresh-on-return";
import { Card, Notice, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { currentLook } from "@/server/look";
import { asMember } from "@/server/member";
import { Notifications } from "./notifications";
import { WallpaperChoice } from "./wallpaper-choice";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const preferences = await asMember("/settings", async (api) => {
    const [, saved] = await Promise.all([
      unwrap(api.GET("/v1/me")),
      // The wallpaper can be chosen without them.
      unwrap(api.GET("/v1/me/notification-preferences")).then((answer) => answer.preferences, () => undefined),
    ]);
    return saved;
  });
  const { wallpaper } = await currentLook();
  return (
    <>
      <PageHeader title="Settings" />
      <Card title="Home wallpaper"><WallpaperChoice chosen={wallpaper} /></Card>
      <Card title="Notifications">
        {preferences ? <Notifications preferences={preferences} /> : <Notice tone="danger">Your notification choices could not be loaded. Reload the page to try again.</Notice>}
      </Card>
      {/* Saving replaces every choice, so what a phone changed meanwhile must be known. */}
      <RefreshOnReturn />
    </>
  );
}
