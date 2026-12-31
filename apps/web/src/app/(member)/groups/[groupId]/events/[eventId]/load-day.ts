import "server-only";
import { type ApiClient, type Schemas, unwrap } from "@/lib/api/client";
import { phaseOf } from "@/lib/circle-day";
import { GROUP_PICTURE } from "@/lib/photo-upload";
import { closedReason } from "@/server/closed";
import { allPages } from "@/server/pages";

/** What another service adds to the day. Undefined when the group has switched it off: then the day goes on without it. */
const unlessClosed = <T>(load: Promise<T>) => load.catch((error: unknown) => {
  if (closedReason(error)) return undefined;
  throw error;
});

/** The day of an event: who is on the way, and the photos and expenses of that time. */
export async function loadDay(api: ApiClient, groupId: string, event: Schemas["Event"]) {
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
  return { journeys: day.journeys, openTime: day.journeyOpenTime, phase, photos, book };
}
export type Day = Awaited<ReturnType<typeof loadDay>>;
