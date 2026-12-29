import type { Metadata } from "next";
import { DebtList } from "@/components/debt-list";
import { BackLink, Card, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { debtsIn } from "@/server/debts";
import { asMember } from "@/server/member";

export const metadata: Metadata = { title: "Your debts" };

/** In all groups, also in those that this person has left or that have closed. */
export default async function DebtsPage() {
  const groups = await asMember("/debts", async (api) => {
    const [{ account }, { obligations }] = await Promise.all([unwrap(api.GET("/v1/me")), unwrap(api.GET("/v1/me/obligations"))]);
    if (!account) throw new Error("the API returned no account");
    return Promise.all([...new Set(obligations.map((o) => o.groupId))].map(async (groupId) => ({
      groupId,
      // A former member no longer learns the group's name.
      name: await unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })).then(({ group }) => group?.name, (error: unknown) => {
        if (error instanceof ApiError && error.status !== 401) return undefined;
        throw error;
      }),
      debts: await debtsIn(api, groupId, account.accountId, obligations),
    })));
  });
  return (
    <>
      <BackLink href="/profile">Profile</BackLink>
      <PageHeader title="Your debts">What you and others owe each other, also in groups that you have left. CircleUp keeps the record. It moves no money.</PageHeader>
      {groups.length === 0 ? <Card><p className="text-muted">You owe nothing, and nobody owes you anything.</p></Card>
      : groups.map(({ groupId, name, debts }) => <Card key={groupId} title={name ?? "A group you are no longer in"}><DebtList debts={debts} /></Card>)}
    </>
  );
}
