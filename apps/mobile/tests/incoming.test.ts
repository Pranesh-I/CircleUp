import { expect, it } from "vitest";
import { findIncoming, fromPush, mayRing } from "@/calls/incoming";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const message = (kind: "INCOMING_CALL" | "CALL_ENDED" | "EVENT_CREATED", call: string, group = id(9)) => ({ kind: `NOTIFICATION_KIND_${kind}` as const, data: { call_id: call, group_id: group, call_kind: "VIDEO" } });

it("rings for the newest call", () => expect(findIncoming([message("EVENT_CREATED", id(3)), message("INCOMING_CALL", id(2)), message("INCOMING_CALL", id(1))], new Set())).toEqual({ groupId: id(9), callId: id(2) }));
it("rings once for a call", () => expect(findIncoming([message("INCOMING_CALL", id(1))], new Set([id(1)]))).toBeUndefined());
it("does not ring for a call that has ended", () => expect(findIncoming([message("CALL_ENDED", id(1)), message("INCOMING_CALL", id(1))], new Set())).toBeUndefined());
it.each([["../x", id(9)], [id(1), "a/b"], ["", ""]])("ignores a message without proper IDs: %s %s", (call, group) => expect(findIncoming([message("INCOMING_CALL", call, group)], new Set())).toBeUndefined());
it("opens the call of a tapped push message", () => expect(fromPush({ kind: "INCOMING_CALL", call_id: id(1), group_id: id(9), "google.sent_time": 1 })).toEqual({ groupId: id(9), callId: id(1) }));
it.each([undefined, null, {}, { kind: "CALL_ENDED", call_id: id(1), group_id: id(9) }, { kind: "INCOMING_CALL", call_id: "../x", group_id: id(9) }, { kind: "INCOMING_CALL" }])("opens nothing for %j", (data) => expect(fromPush(data)).toBeUndefined());
it("ignores a message without data", () => expect(findIncoming([{ kind: "NOTIFICATION_KIND_INCOMING_CALL", data: {} }], new Set())).toBeUndefined());

it.each([
  ["/", true], ["/profile", true], ["/groups/g", true], ["/groups/g/calls", true], ["/groups/g/calls/c", false], ["/incoming/g/c", false],
])("on %s a call may ring: %s", (path, may) => expect(mayRing(path)).toBe(may));
