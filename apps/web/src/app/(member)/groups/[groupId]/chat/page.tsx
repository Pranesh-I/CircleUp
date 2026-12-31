import type { Metadata } from "next";
import { Notice } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { describeGroupStatus } from "@/lib/format";
import { loadChat } from "@/server/chat";
import { asMember } from "@/server/member";
import { loadNames } from "@/server/names";
import { config } from "@/server/config";
import { uploadLimits } from "@/server/upload-limits";
import { Conversation } from "./conversation";

export const metadata: Metadata = { title: "Chat" };

export default async function ChatPage({ params }: PageProps<"/groups/[groupId]/chat">) {
  const { groupId } = await params;
  const { me, group, page, people, limits } = await asMember(`/groups/${encodeURIComponent(groupId)}/chat`, async (api) => {
    const [{ account }, { group }, page, people, rules] = await Promise.all([
      unwrap(api.GET("/v1/me")),
      unwrap(api.GET("/v1/groups/{groupId}", { params: { path: { groupId } } })),
      // A state of the group, not a failure: the page explains it.
      loadChat(api, groupId).catch((error: unknown) => { if (error instanceof ApiError && error.reason === "GROUP_NOT_ACTIVE") return undefined; throw error; }),
      // For the line under the name. The chat works without it.
      unwrap(api.GET("/v1/groups/{groupId}/members", { params: { path: { groupId }, query: { pageSize: 50 } } })).then(
        async ({ members }) => ({ members, names: await loadNames(api, members.map(({ accountId }) => accountId)) }), () => undefined,
      ),
      // For the hints when somebody adds a photo. Media applies the rules itself.
      unwrap(api.GET("/v1/groups/{groupId}/rules", { params: { path: { groupId } } })).then((answer) => answer.rules, () => undefined),
    ]);
    if (!account || !group) throw new Error("the API returned no group or account");
    const others = people?.members.filter(({ accountId }) => accountId !== account.accountId) ?? [];
    return {
      me: account.accountId, group, page, limits: config().storageOrigin && rules?.imagesEnabled !== false ? uploadLimits(rules) : undefined,
      people: others.map(({ accountId, online }) => ({ accountId, name: people?.names?.get(accountId) || "Unknown member", isOnline: online })),
    };
  });
  const { explanation } = describeGroupStatus(group.status);
  return (
    <>
      <h1 className="sr-only">Chat of {group.name}</h1>
      {page
        ? <Conversation key={group.groupId} groupId={group.groupId} groupName={group.name} me={me} people={people} start={page} limits={limits} closed={group.status === "GROUP_STATUS_ACTIVE" ? undefined : explanation ?? "Messages can be written while the group is active."} />
        : <Notice>{explanation ?? "The chat cannot be opened in the group’s current state."}</Notice>}
    </>
  );
}
