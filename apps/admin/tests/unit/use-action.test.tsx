// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/session";
import { useAction } from "@/components/use-action";
import { unwrap, withKey } from "@/lib/api/client";

const wrapper = ({ children }: { children: ReactNode }) => <SessionProvider csrfToken="csrf-1">{children}</SessionProvider>;
const ok = () => Response.json({ organization: { organizationId: "g1" } }, { status: 201 });
const failed = (status: number, reason: string) => Response.json({ error: { code: reason, reason, message: "No", requestId: "r" } }, { status });

function setup(...responses: (() => Response | Promise<Response>)[]) {
  const requests: Request[] = [];
  vi.stubGlobal("fetch", async (request: Request) => { requests.push(request); return responses.shift()!(); });
  const { result } = renderHook(() => useAction((api, name: string, key) => unwrap(
    api.POST("/v1/organizations", { params: { header: withKey(key) }, body: { name } }),
  )), { wrapper });
  const keys = () => requests.map((r) => r.headers.get("idempotency-key"));
  return { result, requests, keys };
}

it("calls this app's own API with the CSRF token", async () => {
  const { result, requests } = setup(ok);
  const done = vi.fn();
  await act(() => result.current.run("Trip", done));
  expect(requests[0]!.url).toBe(`${window.location.origin}/api/v1/organizations`);
  expect(requests[0]!.headers.get("x-csrf-token")).toBe("csrf-1");
  expect(done).toHaveBeenCalledWith({ organization: { organizationId: "g1" } });
});

it("repeats the key after an unclear outcome and not after a clear one", async () => {
  const { result, keys } = setup(() => failed(504, "DEADLINE_EXCEEDED"), () => { throw new TypeError("offline"); }, ok, ok);
  await act(() => result.current.run("Trip"));
  expect(result.current.error).toMatchObject({ reason: "DEADLINE_EXCEEDED" });
  await act(() => result.current.run("Trip"));
  expect(result.current.error).toMatchObject({ reason: "NETWORK" });
  await act(() => result.current.run("Trip"));
  expect(result.current.error).toBeUndefined();
  await act(() => result.current.run("Trip"));
  const [first, second, third, fourth] = keys();
  expect(second).toBe(first);
  expect(third).toBe(first);
  expect(fourth).not.toBe(first);
});

it("ignores a second click while the first is running", async () => {
  let finish!: (response: Response) => void;
  const { result, requests } = setup(() => new Promise<Response>((resolve) => { finish = resolve; }));
  await act(async () => {
    const first = result.current.run("Trip");
    await result.current.run("Trip");
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    finish(ok());
    await first;
  });
  expect(requests).toHaveLength(1);
});
