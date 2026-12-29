import { randomUUID } from "node:crypto";
import type { components } from "../../src/lib/api/schema.ts";
import { invalid, Refusal } from "./refusal.ts";

type Schemas = components["schemas"];
interface Stored { value: Omit<Schemas["Poll"], "myOptionId" | "leadingOptionIds">; votes: Map<string, string> }

/** The polls of one group, with the rules of services/event-svc. */
export class FakePolls {
  readonly #groupId: string;
  #polls: Stored[] = [];

  constructor(groupId: string) {
    this.#groupId = groupId;
  }

  create(creatorAccountId: string, { question = "", options = [] }: Schemas["CreatePollBody"]): Stored {
    const texts = options.map((text) => text.trim());
    if (!question.trim() || texts.some((text) => !text) || texts.length < 2 || texts.length > 10 || new Set(texts.map((t) => t.toLowerCase())).size < texts.length) throw invalid("A poll needs a question and 2 to 10 different options");
    const poll: Stored = {
      value: { pollId: randomUUID(), groupId: this.#groupId, question: question.trim(), options: texts.map((text) => ({ optionId: randomUUID(), text, votes: 0 })), creatorAccountId, closed: false, createTime: new Date().toISOString(), eventId: "" },
      votes: new Map(),
    };
    this.#polls = [poll, ...this.#polls];
    return poll;
  }

  list = (): Stored[] => this.#polls;

  find(pollId: string): Stored {
    const poll = this.#polls.find(({ value }) => value.pollId === pollId);
    if (!poll) throw new Refusal(404, "NOT_FOUND", "There is no such poll in this group");
    return poll;
  }

  vote(pollId: string, accountId: string, optionId: string): Stored {
    const poll = this.find(pollId);
    if (poll.value.closed) throw new Refusal(422, "FAILED_PRECONDITION", "The poll is closed");
    if (!optionId) poll.votes.delete(accountId);
    else if (poll.value.options.some((option) => option.optionId === optionId)) poll.votes.set(accountId, optionId);
    else throw new Refusal(404, "NOT_FOUND", "There is no such option in this poll");
    return poll;
  }

  #own(pollId: string, accountId: string, isOwner: boolean): Stored {
    const poll = this.find(pollId);
    if (!isOwner && poll.value.creatorAccountId !== accountId) throw new Refusal(403, "PERMISSION_DENIED");
    return poll;
  }

  close(pollId: string, accountId: string, isOwner: boolean): Stored {
    const poll = this.#own(pollId, accountId, isOwner);
    poll.value.closed = true;
    return poll;
  }

  /** The poll whose result becomes an event now. */
  forEvent(pollId: string, accountId: string, isOwner: boolean): Stored {
    const poll = this.#own(pollId, accountId, isOwner);
    if (!poll.value.closed || poll.value.eventId) throw new Refusal(422, "FAILED_PRECONDITION", "There is already an event from this poll");
    return poll;
  }

  /** As this member sees it. */
  view({ value, votes }: Stored, accountId: string, members: Set<string>): Schemas["Poll"] {
    const counted = [...votes].filter(([voter]) => members.has(voter)).map(([, optionId]) => optionId);
    const options = value.options.map((option) => ({ ...option, votes: counted.filter((id) => id === option.optionId).length }));
    const most = Math.max(...options.map((option) => option.votes));
    return { ...value, options, myOptionId: votes.get(accountId) ?? "", leadingOptionIds: options.filter((option) => most > 0 && option.votes === most).map((option) => option.optionId) };
  }
}
