import { type ApiClient, type Schemas, unwrap, withKey } from "@/lib/api/client";

export type Kind = Schemas["NotificationKind"];
export type Preferences = Schemas["Preferences"];

/** The kinds that the services send to phones today. The contract knows more, but a switch for those would do nothing. */
export const KINDS: [Kind, string][] = [
  ["NOTIFICATION_KIND_INCOMING_CALL", "Incoming calls"], ["NOTIFICATION_KIND_GROUP_INVITATION", "Invitations to a group"], ["NOTIFICATION_KIND_EVENT_CHANGED", "Changed or cancelled events"],
  ["NOTIFICATION_KIND_EVENT_REMINDER", "Reminders before an event"], ["NOTIFICATION_KIND_EVENT_STARTED", "An event starts"],
  ["NOTIFICATION_KIND_CHAT_MESSAGE", "New messages"], ["NOTIFICATION_KIND_SETTLEMENT_CHANGED", "Payment reminders"],
];

/** Everything, one kind, or whether names and words are shown. */
export type Change = { kind?: Kind; isOn: boolean } | { showsWords: boolean };
export const showsWords = (preferences: Preferences) => preferences.hidePreviews !== true;
export const isOn = (preferences: Preferences, kind?: Kind) => (kind ? !preferences.mutedKinds?.includes(kind) : preferences.pushEnabled === true);

export async function loadPreferences(api: ApiClient): Promise<Preferences> {
  const { preferences } = await unwrap(api.GET("/v1/me/notification-preferences"));
  if (!preferences) throw new Error("the API returned no preferences");
  return preferences;
}

function apply(now: Preferences, change: Change): Preferences {
  if ("showsWords" in change) return { ...now, hidePreviews: !change.showsWords };
  if (!change.kind) return { ...now, pushEnabled: change.isOn };
  const others = (now.mutedKinds ?? []).filter((kind) => kind !== change.kind);
  return { ...now, mutedKinds: change.isOn ? others : [...others, change.kind] };
}

/** Saving replaces everything, so what is saved now is read first: another device may have changed something else. */
export async function changePreferences(api: ApiClient, change: Change, key: string): Promise<Preferences> {
  const now = await loadPreferences(api);
  const wanted = apply(now, change);
  const { preferences } = await unwrap(api.PUT("/v1/me/notification-preferences", { params: { header: withKey(key) }, body: { preferences: wanted } }));
  return preferences ?? wanted;
}
