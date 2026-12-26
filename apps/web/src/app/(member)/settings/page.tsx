import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { currentLook } from "@/server/look";
import { asMember } from "@/server/member";
import { WallpaperChoice } from "./wallpaper-choice";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  await asMember("/settings", (api) => unwrap(api.GET("/v1/me")));
  const { wallpaper } = await currentLook();
  return (
    <>
      <PageHeader title="Settings" />
      <Card title="Home wallpaper"><WallpaperChoice chosen={wallpaper} /></Card>
    </>
  );
}
