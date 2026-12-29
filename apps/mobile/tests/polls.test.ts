import { expect, it } from "vitest";
import { checkPoll, countVotes, loadPolls, loadWinner } from "@/events/polls";
import { fakeApi, refusal } from "./helpers";

const poll = { pollId: "p", groupId: "g", question: "Where?", options: [{ optionId: "1", text: "Goa", votes: 2 }], creatorAccountId: "a", closed: true, myOptionId: "", leadingOptionIds: ["1"], eventId: "" };
const list = (part: object = {}) => ({ polls: [{ ...poll, ...part }], nextPageToken: "" });
const me = { account: { accountId: "a" } }, group = { group: { groupId: "g", ownerAccountId: "o", status: "GROUP_STATUS_ACTIVE" } };

it("leaves out empty options and what stands around the words", () => {
  expect(checkPoll(" Where? ", [" Goa", "", "Ooty "])).toEqual({ problems: {}, body: { question: "Where?", options: ["Goa", "Ooty"] } });
});
it("explains what is missing or there twice", () => {
  expect(checkPoll(" ", ["Goa", " "])).toEqual({ problems: { question: "Enter a question.", options: "Enter at least two options." }, body: undefined });
  expect(checkPoll("Where?", ["Goa", " goa"]).problems.options).toBe("Two options are the same.");
  expect([0, 1, 2].map(countVotes)).toEqual(["0 votes", "1 vote", "2 votes"]);
});
it("lists the polls with the names, or says why it cannot", async () => {
  expect(await loadPolls(fakeApi(me, group, list(), { profiles: [{ accountId: "a", displayName: "Asha" }] }).api, "g", 1))
    .toMatchObject({ me: "a", isOwner: false, isActive: true, names: { a: "Asha" }, list: { items: [{ pollId: "p" }] } });
  expect((await loadPolls(fakeApi(me, group, refusal(403, "FEATURE_DISABLED")).api, "g", 1)).list).toBe("FEATURE_DISABLED");
});
it("only a closed poll without an event becomes one", async () => {
  const find = (part: object, option = "1") => loadWinner(fakeApi(list(part)).api, "g", "p", option);
  expect(await find({})).toEqual({ pollId: "p", title: "Goa", question: "Where?" });
  expect([await find({ closed: false }), await find({ eventId: "e" }), await find({}, "2"), await find({ pollId: "other" })]).toEqual([undefined, undefined, undefined, undefined]);
});
