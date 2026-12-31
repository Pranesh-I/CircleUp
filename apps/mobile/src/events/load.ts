import { allMembers, allPages, closedReason, somePages } from "@/expenses/pages";
import { type ApiClient, type Schemas, unwrap } from "@/lib/api/client";
import { comingUp, monthOf } from "@/lib/event-time";
import { loadNames } from "@/lib/people";
import { GROUP_PICTURE } from "@/photos/rules";
import { phaseOf } from "./circle-day";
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
  return { me: account, event, groupName: group.name, isActive, canAnswer: isOpen(event.status) && isActive, canCancel, canChange: canCancel && isActive };
}

/** What another service adds to the day. Undefined when the group has switched it off: then the day goes on without it. */
const unlessClosed = <T>(load: Promise<T>) => load.catch((error: unknown) => {
  if (closedReason(error)) return undefined;
  throw error;
});

/** Circle Day: who is on the way to an event, and the photos and expenses of that time. */
export async function loadDay(api: ApiClient, groupId: string, event: Pick<Schemas["Event"], "eventId" | "status">) {
  const inGroup = { path: { groupId } };
  const { day } = await unwrap(api.GET("/v1/groups/{groupId}/events/{eventId}/day", { params: { path: { groupId, eventId: event.eventId } } }));
  if (!day) throw new Error("the API returned no day");
  const now = Date.now();
  const phase = phaseOf(event, day, now);
  const hasBegun = (time: string | undefined) => phase !== undefined && now >= Date.parse(time ?? "");
  const [photos, book] = await Promise.all([
    hasBegun(day.photoStartTime) ? unlessClosed(allPages(async (pageToken) => {
      const list = await unwrap(api.GET("/v1/groups/{groupId}/photos", { params: { ...inGroup, query: { pageSize: 100, pageToken, createAfter: day.photoStartTime, createBefore: day.photoEndTime } } }));
      return { items: list.photos.filter((photo) => photo.caption !== GROUP_PICTURE), next: list.nextPageToken };
    })) : undefined,
    hasBegun(day.expenseStartTime) ? unlessClosed(Promise.all([
      allPages(async (pageToken) => {
        const list = await unwrap(api.GET("/v1/groups/{groupId}/expenses", { params: { ...inGroup, query: { pageSize: 100, pageToken, expenseAfter: day.expenseStartTime, expenseBefore: day.expenseEndTime } } }));
        return { items: list.expenses.filter((expense) => expense.status === "EXPENSE_STATUS_ACTIVE"), next: list.nextPageToken };
      }),
      unwrap(api.GET("/v1/groups/{groupId}/debts", { params: inGroup })),
    ]).then(([expenses, { debts, currencyCode }]) => ({ expenses, debts, currencyCode }))) : undefined,
  ]);
  return { journeys: day.journeys, phase, photos, book };
}
export type Day = Awaited<ReturnType<typeof loadDay>>;

/** The event with everybody's answer, and its day. */
export async function loadEventWithAnswers(api: ApiClient, groupId: string, eventId: string) {
  const [shown, rsvps, members] = await Promise.all([
    loadEvent(api, groupId, eventId),
    allPages(async (pageToken) => {
      const list = await unwrap(api.GET("/v1/groups/{groupId}/events/{eventId}/rsvps", { params: { path: { groupId, eventId }, query: { pageSize: 100, pageToken } } }));
      return { items: list.rsvps, next: list.nextPageToken };
    }),
    allMembers(api, groupId),
  ]);
  const day = await loadDay(api, groupId, shown.event);
  const names = await loadNames(api, [...members, ...rsvps, ...day.journeys].map((p) => p.accountId).concat(
    shown.event.creatorAccountId, (day.photos ?? []).map((photo) => photo.uploaderAccountId), (day.book?.expenses ?? []).map((one) => one.payerAccountId),
    (day.book?.debts ?? []).flatMap((debt) => [debt.debtorAccountId, debt.creditorAccountId]),
  ));
  return { ...shown, day, coming: rsvps.filter((one) => one.answer === "RSVP_ANSWER_YES").length, names, answers: groupAnswers(rsvps, members) };
}

/** Yes, maybe, no, and nobody forgotten who has not answered. */
export function groupAnswers(rsvps: Schemas["Rsvp"][], members: Pick<Schemas["Member"], "accountId">[]): { text: string; people: string[] }[] {
  const known = ANSWERS.map(([value, text]) => ({ text: text as string, people: rsvps.filter((r) => r.answer === value).map((r) => r.accountId) }));
  const answered = new Set(known.flatMap((answer) => answer.people));
  return [...known, { text: "No answer yet", people: members.map((m) => m.accountId).filter((id) => !answered.has(id)) }].filter((answer) => answer.people.length);
}
