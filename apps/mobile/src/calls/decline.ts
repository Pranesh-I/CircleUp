import { AppRegistry } from "react-native";
import { api, session } from "@/auth";
import { unwrap, withKey } from "@/lib/api/client";
import * as Crypto from "expo-crypto";
import type { Incoming } from "./incoming";

/** Declines from the notification, without a screen. If it does not work, the call ends as not answered. */
export async function declineInBackground({ groupId, callId }: Incoming): Promise<void> {
  if (session.state === "loading") await session.restore();
  await unwrap(api.POST("/v1/groups/{groupId}/calls/{callId}/decline", { params: { path: { groupId, callId }, header: withKey(Crypto.randomUUID()) } }));
}

AppRegistry.registerHeadlessTask("CircleUpDecline", () => (call: Incoming) => declineInBackground(call).catch(() => undefined));
