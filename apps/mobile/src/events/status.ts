import type { Schemas } from "@/lib/api/client";

/** Undefined for the ordinary case. Clients must tolerate values added to the contract later. */
export function eventLabel(status: Schemas["EventStatus"]): string | undefined {
  if (status === "EVENT_STATUS_SCHEDULED") return undefined;
  return ({ EVENT_STATUS_STARTED: "Started", EVENT_STATUS_CANCELLED: "Cancelled", EVENT_STATUS_ENDED: "Over" } as Partial<Record<Schemas["EventStatus"], string>>)[status] ?? "Unknown status";
}

export const isOpen = (status: Schemas["EventStatus"]) => status === "EVENT_STATUS_SCHEDULED" || status === "EVENT_STATUS_STARTED";

export const ANSWERS = [["RSVP_ANSWER_YES", "Yes"], ["RSVP_ANSWER_MAYBE", "Maybe"], ["RSVP_ANSWER_NO", "No"]] as const satisfies [Schemas["RsvpAnswer"], string][];
export const answerLabel = (answer: Schemas["RsvpAnswer"]) => ANSWERS.find(([value]) => value === answer)?.[1];

/** Why the events of a group cannot be opened. */
export const CLOSED: Record<string, string> = {
  FEATURE_DISABLED: "Events are switched off for this group.",
  GROUP_NOT_ACTIVE: "The events of this group cannot be opened in its current state.",
};

export function describeStart(event: Schemas["Event"]): string {
  return event.startAction !== "START_ACTION_CALL" ? "Everybody is notified" : event.callKind === "CALL_KIND_VIDEO" ? "A video call starts" : "An audio call starts";
}

/** For whatever map app the phone has. */
export function directions({ name, address, latitude, longitude }: Schemas["Place"]): string {
  const label = [name, address].filter(Boolean).join(", ");
  return latitude === undefined || longitude === undefined ? `geo:0,0?q=${encodeURIComponent(label)}` : `geo:0,0?q=${latitude},${longitude}${label ? `(${encodeURIComponent(label).replace(/[()]/g, "")})` : ""}`;
}
