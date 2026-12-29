import { allPages, closedReason, somePages } from "@/expenses/pages";
import { type ApiClient, unwrap } from "@/lib/api/client";
import { loadNames } from "@/lib/people";

/** The server's limits. The rules are those of apps/web/src/lib/polls.ts. */
export const QUESTION_LENGTH = 200;
export const OPTION_LENGTH = 100;
export const LEAST_OPTIONS = 2;
export const MOST_OPTIONS = 10;

/** What is wrong with a poll, if anything. Empty fields are left out. */
export function checkPoll(question: string, options: string[]): { problems: { question?: string; options?: string }; body?: { question: string; options: string[] } } {
  const written = options.map((text) => text.trim()).filter(Boolean);
  const isTwice = new Set(written.map((text) => text.toLocaleLowerCase())).size < written.length;
  const problems = {
    ...(!question.trim() && { question: "Enter a question." }),
    ...(written.length < LEAST_OPTIONS ? { options: "Enter at least two options." } : isTwice && { options: "Two options are the same." }),
  };
  return { problems, body: Object.keys(problems).length ? undefined : { question: question.trim(), options: written } };
}

export const countVotes = (count: number) => `${count} ${count === 1 ? "vote" : "votes"}`;

/** Why the polls of a group cannot be opened. */
export const CLOSED_POLLS: Record<string, string> = {
  FEATURE_DISABLED: "Events are switched off for this group.",
  GROUP_NOT_ACTIVE: "The polls of this group cannot be opened in its current state.",
};

const page = async (api: ApiClient, groupId: string, pageSize: number, pageToken: string | undefined) => {
  const { polls, nextPageToken } = await unwrap(api.GET("/v1/groups/{groupId}/polls", { params: { path: { groupId }, query: { pageSize, pageToken } } }));
  return { items: polls, next: nextPageToken };
};

/** The newest polls, who asked, and what this person may do. Event checks that again. */
export async function loadPolls(api: ApiClient, groupId: string, pages: number) {
  const [{ account }, { group }, list] = await Promise.all([
    unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })),
    somePages(pages, (pageToken) => page(api, groupId, 20, pageToken)).catch((error: unknown) => {
      const reason = closedReason(error);
      if (reason) return reason;
      throw error;
    }),
  ]);
  if (!account || !group) throw new Error("the API returned no group or account");
  const names = typeof list === "string" ? {} : await loadNames(api, list.items.map((poll) => poll.creatorAccountId));
  return { me: account.accountId, isOwner: group.ownerAccountId === account.accountId, isActive: group.status === "GROUP_STATUS_ACTIVE", list, names };
}

/** A closed poll with the option that won, for the event that comes from it. */
export interface Winner { pollId: string; title: string; question: string }
/** Undefined when the poll cannot become an event any more. */
export async function loadWinner(api: ApiClient, groupId: string, pollId: string, optionId: string): Promise<Winner | undefined> {
  const poll = (await allPages((pageToken) => page(api, groupId, 100, pageToken))).find((one) => one.pollId === pollId);
  const option = poll?.options.find((one) => one.optionId === optionId);
  return poll?.closed && !poll.eventId && option ? { pollId, title: option.text, question: poll.question } : undefined;
}
