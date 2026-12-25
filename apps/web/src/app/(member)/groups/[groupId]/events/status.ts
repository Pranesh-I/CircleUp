import type { Schemas } from "@/lib/api/client";

/** Whether the web app has the screens to join a call (CU-117). Until then it offers no way to start one. */
export const HAS_CALLS: boolean = false;

/** Undefined for the ordinary case. Clients must tolerate values added to the contract later. */
export function eventLabel(status: Schemas["EventStatus"]): string | undefined {
  if (status === "EVENT_STATUS_SCHEDULED") return undefined;
  return { EVENT_STATUS_STARTED: "Started", EVENT_STATUS_CANCELLED: "Cancelled", EVENT_STATUS_ENDED: "Over" }[status as string] ?? "Unknown status";
}

export const isOpen = (status: Schemas["EventStatus"]) => status === "EVENT_STATUS_SCHEDULED" || status === "EVENT_STATUS_STARTED";

export const ANSWERS = [["RSVP_ANSWER_YES", "Yes"], ["RSVP_ANSWER_MAYBE", "Maybe"], ["RSVP_ANSWER_NO", "No"]] as const satisfies [Schemas["RsvpAnswer"], string][];
