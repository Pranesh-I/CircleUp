import { expect, it } from "vitest";
import { dayIn, loadCandidates, occasions, remember } from "@/lib/memories";
import { createApiClient, type Schemas } from "@/lib/api/client";
import { GROUP_PICTURE } from "@/lib/photo-upload";

const NOW = Date.parse("2027-01-05T20:00:00Z"); // In India it is already 6 January.
const photo = (photoId: string, createTime: string, caption = "") => ({ photoId, createTime, caption }) as Schemas["Photo"];

it("finds the days that today reminds of", () => {
  const days = occasions("2027-03-31");
  expect(days.at(-1)).toEqual({ label: "1 week ago", day: "2027-03-24" });
  expect(days.filter((one) => one.label === "1 month ago")).toEqual([]); // There is no 31 February.
  expect(days.slice(-3, -1)).toEqual([{ label: "2 years ago", day: "2025-03-31" }, { label: "1 year ago", day: "2026-03-31" }]);
  expect(occasions("2027-01-05").slice(-2)).toEqual([{ label: "1 month ago", day: "2026-12-05" }, { label: "1 week ago", day: "2026-12-29" }]);
  expect(occasions("2028-02-29").filter((one) => one.label.includes("year")).map((one) => one.day)).toEqual(["2008-02-29", "2012-02-29", "2016-02-29", "2020-02-29", "2024-02-29"]);
});

it("counts the days of the person who looks", () => {
  expect([dayIn("UTC", NOW), dayIn("Asia/Kolkata", NOW)]).toEqual(["2027-01-05", "2027-01-06"]);
  const found = { photos: [photo("a", "2026-01-05T20:00:00Z"), photo("b", "2026-01-05T10:00:00Z"), photo("c", "2026-01-09T10:00:00Z")], events: [{ title: "Goa trip", startTime: "2026-01-05T21:00:00Z" }] };
  expect(remember(found, NOW, "Asia/Kolkata")).toEqual([{ label: "1 year ago", title: "Goa trip", photos: [found.photos[0]] }]);
  expect(remember(found, NOW, "UTC")).toEqual([{ label: "1 year ago", title: "Goa trip", photos: found.photos.slice(0, 2) }]);
  expect(remember({ photos: [], events: found.events }, NOW, "UTC")).toEqual([]); // An event without a photo is no memory.
});

/** An API that answers by path, and the questions that it got. */
function fake(answer: (path: string) => Response) {
  const asked: URL[] = [];
  return { asked, api: createApiClient({ baseUrl: "https://api.test", fetch: async (request) => { const url = new URL(request.url); asked.push(url); return answer(url.pathname); } }) };
}

it("asks nothing about the time before the group", async () => {
  const { api, asked } = fake(() => Response.json({ photos: [], events: [] }));
  expect(await loadCandidates(api, "g", "2027-01-04T00:00:00Z", NOW)).toEqual({ photos: [], events: [] });
  expect(asked).toEqual([]);
  await loadCandidates(api, "g", "2026-12-20T00:00:00Z", NOW);
  expect(asked.map((url) => [url.pathname, url.searchParams.get("createAfter"), url.searchParams.get("createBefore")])).toEqual([["/v1/groups/g/photos", "2026-12-27T00:00:00.000Z", "2027-01-01T00:00:00.000Z"]]);
});

it("leaves out pictures of the group and cancelled events, and works without events", async () => {
  const photos = [photo("a", "2026-12-29T10:00:00Z"), photo("b", "2026-12-29T10:00:00Z", GROUP_PICTURE)];
  const events = [{ title: "Off", startTime: "2026-12-29T09:00:00Z", status: "EVENT_STATUS_CANCELLED" }, { title: "Beach", startTime: "2026-12-29T09:00:00Z", status: "EVENT_STATUS_ENDED" }];
  const good = await loadCandidates(fake((path) => Response.json(path.endsWith("photos") ? { photos } : { events })).api, "g", "2026-12-20T00:00:00Z", NOW);
  expect(remember(good, NOW, "UTC")).toEqual([{ label: "1 week ago", title: "Beach", photos: [photos[0]] }]);
  const off = await loadCandidates(fake((path) => (path.endsWith("photos") ? Response.json({ photos }) : Response.json({ error: { reason: "FEATURE_DISABLED", message: "" } }, { status: 403 }))).api, "g", "2026-12-20T00:00:00Z", NOW);
  expect(remember(off, NOW, "UTC")).toEqual([{ label: "1 week ago", title: undefined, photos: [photos[0]] }]);
});
