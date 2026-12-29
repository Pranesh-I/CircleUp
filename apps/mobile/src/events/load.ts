import { allMembers, allPages, closedReason, somePages } from "@/expenses/pages";
import { type ApiClient, type Schemas, unwrap } from "@/lib/api/client";
import { comingUp, monthOf } from "@/lib/event-time";
import { loadNames } from "@/lib/people";
import { ANSWERS, isOpen } from "./status";

/** What is coming up, or one month (`2026-12`). The API lists the earliest first, so "everything before now" would begin with the oldest. */
export async function loadEvents(api: ApiClient, groupId: string, month: string | undefined, pages: number) {
  const period = month ? (({ startAfter, startBefore }) => ({ startAfter, startBefore }))(monthOf(month)) : comingUp();
  const [{ group }, list] = await Promise.all([
    unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })),
    somePages(pages, async (pageToken) => {
      const { events, nextPageToken } = await unwrap(api.GET("/v1/groups/{groupId}/events", { params: { path: { groupId }, query: { ...period, pageSize: 20, pageToken } } }));
      return { items: events, next: nextPageToken };
    }).catch((error: unknown) => {
      const reason = closedReason(error);
      if (reason) return reason;
      throw error;
    }),
  ]);
  if (!group) throw new Error("the API returned no group");
  return { isActive: group.status === "GROUP_STATUS_ACTIVE", list };
}

/** An event, and what this person may do with it. Event checks that again. */
export async function loadEvent(api: ApiClient, groupId: string, eventId: string) {
  const [{ account }, { group }, { event }] = await Promise.all([
    unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })),
    unwrap(api.GET("/v1/groups/{groupId}/events/{eventId}", { params: { path: { groupId, eventId } } })),
  ]);
  if (!account || !group || !event) throw new Error("the API returned no event, group or account");
  const isActive = group.status === "GROUP_STATUS_ACTIVE";
  // Cancelling is possible in every group that can be looked at.
  const canCancel = isOpen(event.status) && (event.creatorAccountId === account.accountId || group.ownerAccountId === account.accountId);
  return { me: account, event, isActive, canAnswer: isOpen(event.status) && isActive, canCancel, canChange: canCancel && isActive };
}

/** The event with everybody's answer. */
export async function loadEventWithAnswers(api: ApiClient, groupId: string, eventId: string) {
  const [shown, rsvps, members] = await Promise.all([
    loadEvent(api, groupId, eventId),
    allPages(async (pageToken) => {
      const list = await unwrap(api.GET("/v1/groups/{groupId}/events/{eventId}/rsvps", { params: { path: { groupId, eventId }, query: { pageSize: 100, pageToken } } }));
      return { items: list.rsvps, next: list.nextPageToken };
    }),
    allMembers(api, groupId),
  ]);
  const names = await loadNames(api, [...members, ...rsvps].map((p) => p.accountId).concat(shown.event.creatorAccountId));
  return { ...shown, names, answers: groupAnswers(rsvps, members) };
}

/** Yes, maybe, no, and nobody forgotten who has not answered. */
export function groupAnswers(rsvps: Schemas["Rsvp"][], members: Pick<Schemas["Member"], "accountId">[]): { text: string; people: string[] }[] {
  const known = ANSWERS.map(([value, text]) => ({ text: text as string, people: rsvps.filter((r) => r.answer === value).map((r) => r.accountId) }));
  const answered = new Set(known.flatMap((answer) => answer.people));
  return [...known, { text: "No answer yet", people: members.map((m) => m.accountId).filter((id) => !answered.has(id)) }].filter((answer) => answer.people.length);
}
