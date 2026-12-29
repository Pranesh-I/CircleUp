import { expect, it } from "vitest";
import { countNew } from "@/lib/chat";
import { countVotes } from "@/lib/format";
import { checkPoll } from "@/lib/polls";

it("leaves out empty options and what stands around the words", () => {
  expect(checkPoll(" Where? ", [" Goa", "", "Ooty "])).toEqual({ question: undefined, options: undefined, body: { question: "Where?", options: ["Goa", "Ooty"] } });
});
it("explains what is missing or there twice", () => {
  expect(checkPoll(" ", ["Goa", " "])).toMatchObject({ question: "Enter a question.", options: "Enter at least two options." });
  expect(checkPoll("Where?", ["Goa", " goa"]).options).toBe("Two options are the same.");
});
it("counts in words", () => {
  expect([1, 2, 99, 100].map(countNew)).toEqual(["1 new message", "2 new messages", "99 new messages", "more than 99 new messages"]);
  expect([0, 1, 2].map(countVotes)).toEqual(["0 votes", "1 vote", "2 votes"]);
});
