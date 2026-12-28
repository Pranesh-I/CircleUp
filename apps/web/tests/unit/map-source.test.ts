// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeMap } from "../fakes/map.ts";
import type { FakeOidc } from "../fakes/oidc.ts";
import { Browser, signIn, startOidc } from "./helpers";

let oidc: FakeOidc;
let map: FakeMap;
let browser: Browser;

beforeAll(async () => {
  map = await new FakeMap().start();
  oidc = await startOidc({ MAP_ORIGIN: map.origin });
});
afterAll(() => Promise.all([oidc.stop(), map.stop()]));
beforeEach(async () => {
  map.mode = "ok";
  map.requests.length = 0;
  browser = new Browser();
  await signIn(browser, oidc);
  delete (globalThis as { circleupMap?: unknown }).circleupMap;
  vi.resetModules();
});

async function tile(z: string, x: string, y: string, search = "") {
  const { GET } = await import("@/app/api/map/tiles/[z]/[x]/[y]/route");
  const request = browser.request(`/api/map/tiles/${z}/${x}/${y}${search}`, { headers: { "user-agent": "Personal Phone 9", "x-forwarded-for": "203.0.113.7", "x-csrf-token": "secret", authorization: "Bearer secret", referer: "http://localhost:3000/groups/g1" } });
  return GET(request, { params: Promise.resolve({ z, x, y }) });
}
async function font(stack: string, range: string) {
  const { GET } = await import("@/app/api/map/fonts/[stack]/[range]/route");
  return GET(browser.request("/api/map/fonts/a/b"), { params: Promise.resolve({ stack, range }) });
}

describe("map through our server", () => {
  it("fetches one tile, and tells the provider nothing about the person", async () => {
    const response = await tile("14", "11720", "7599");
    expect([response.status, response.headers.get("cache-control"), response.headers.get("content-type")]).toEqual([200, "no-store", "application/x-protobuf"]);
    expect(map.requests.map((r) => r.path)).toEqual(["/planet", "/planet/20261220_080001_pt/14/11720/7599.pbf"]);
    for (const { headers } of map.requests) {
      expect(headers["user-agent"]).toBe("CircleUp-Web");
      for (const name of ["cookie", "authorization", "referer", "origin", "x-forwarded-for", "forwarded", "x-csrf-token"]) expect(headers).not.toHaveProperty(name);
      expect(JSON.stringify(headers)).not.toMatch(/203\.0\.113\.7|Personal|secret|circleup_session/);
    }
  });

  it("fetches a part that several people look at only once", async () => {
    await Promise.all([tile("3", "1", "1"), tile("3", "1", "1")]);
    await tile("3", "1", "1");
    expect(map.requests.filter((r) => r.path.endsWith("/3/1/1.pbf"))).toHaveLength(1);
  });

  it.each([
    ["15", "0", "0"], ["-1", "0", "0"], ["1", "2", "0"], ["1", "0", "2"], ["01", "0", "0"], ["1", "0.5", "0"], ["1e1", "0", "0"],
    ["2", "..", "0"], ["2", "1%2F..", "0"], ["", "0", "0"], ["14", "99999999", "0"], ["NaN", "0", "0"],
  ])("refuses tile %s/%s/%s without asking the provider", async (z, x, y) => {
    expect((await tile(z, x, y)).status).toBe(404);
    expect(map.requests).toEqual([]);
  });

  it("serves the letters of one font only", async () => {
    expect((await font("Noto Sans Regular", "0-255")).status).toBe(200);
    for (const [stack, range] of [["Other", "0-255"], ["Noto Sans Regular", "1-256"], ["Noto Sans Regular", "0-65535"], ["Noto Sans Regular", "65536-65791"], ["..", "0-255"]]) {
      expect((await font(stack!, range!)).status).toBe(404);
    }
    expect(map.requests.map((r) => r.path)).toEqual(["/fonts/Noto%20Sans%20Regular/0-255.pbf"]);
  });

  it("is for signed-in people only, and takes no other input", async () => {
    expect((await tile("1", "0", "0", "?url=http://evil.example")).status).toBe(404);
    browser.cookies.clear();
    expect((await tile("1", "0", "0")).status).toBe(401);
    expect(map.requests).toEqual([]);
  });

  it.each(["down", "huge", "redirect", "elsewhere"] as const)("answers 503 when the provider is %s, and logs no place", async (mode) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    map.mode = mode;
    expect((await tile("14", "11720", "7599")).status).toBe(503);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/11720|7599/);
  });

  it("tries again when a connection fails, and shows an old part when all fail", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    map.mode = "cut";
    map.cuts = 2;
    expect((await tile("1", "0", "0")).status).toBe(200);
    const kept = (globalThis as unknown as { circleupMap: { kept: Map<string, { until: number }> } }).circleupMap.kept;
    for (const one of kept.values()) one.until = 0;
    map.cuts = 99;
    expect((await tile("1", "0", "0")).status).toBe(200);
    expect((await tile("1", "1", "0")).status).toBe(503);
  }, 10_000);

  it("gives up on a slow provider after five seconds", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    map.mode = "slow";
    const since = Date.now();
    expect((await tile("1", "0", "0")).status).toBe(503);
    expect(Date.now() - since).toBeLessThan(6000);
  }, 10_000);

  it("stops somebody who copies the map", async () => {
    let refused = 0;
    for (let i = 0; i < 610; i += 1) if ((await tile("10", String(i), "0")).status === 429) refused += 1;
    expect(refused).toBe(10);
  });

  it("without a provider there is no map", async () => {
    vi.stubEnv("MAP_ORIGIN", "");
    try {
      expect((await tile("1", "0", "0")).status).toBe(503);
      expect(map.requests).toEqual([]);
    } finally {
      vi.stubEnv("MAP_ORIGIN", map.origin);
    }
  });
});
