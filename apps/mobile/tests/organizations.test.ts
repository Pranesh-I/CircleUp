import { describe, expect, it } from "vitest";
import { answerInvitation, leaveOrganization, loadOrganizations } from "@/account/organizations";
import { createApiClient } from "@/lib/api/client";
import { fakeApi, offline, refusal } from "./helpers";

const account = { organizations: [{ organizationId: "o1", role: "ORGANIZATION_ROLE_ADMIN" }, { organizationId: "o2", role: "ORGANIZATION_ROLE_MEMBER" }] };
const invitation = { invitationId: "i1", organizationId: "o3", organizationName: "Chess club" };

function loading(answers: Record<string, unknown>) {
  return loadOrganizations(createApiClient({
    baseUrl: "https://api.test",
    fetch: async (request) => {
      const { pathname, searchParams } = new URL(request.url);
      const answer = answers[pathname + (searchParams.get("pageToken") ?? "")];
      if (answer instanceof Error) throw answer;
      return answer instanceof Response ? answer : Response.json(answer);
    },
  }));
}

describe("the page", () => {
  const all = {
    "/v1/me": { account }, "/v1/organization-invitations": { invitations: [invitation], nextPageToken: "" },
    "/v1/organizations": { organizations: [{ organizationId: "o1", name: "School" }, { organizationId: "o9", name: "Not mine" }], nextPageToken: "2" },
    "/v1/organizations2": { organizations: [{ organizationId: "o2", name: "Work" }], nextPageToken: "" },
  };
  it("shows one's own, also when the API lists more, and the invitations", async () => expect(await loading(all)).toEqual({
    mine: [{ organizationId: "o1", name: "School", isAdmin: true }, { organizationId: "o2", name: "Work", isAdmin: false }], invitations: [invitation],
  }));
  it("works without the names", async () => {
    expect((await loading({ ...all, "/v1/organizations": refusal(503, "UNAVAILABLE") })).mine.map((one) => one.name)).toEqual(["Unknown organization", "Unknown organization"]);
  });
  it("does not hide that the invitations are missing", async () => {
    await expect(loading({ ...all, "/v1/organization-invitations": offline() })).rejects.toMatchObject({ reason: "NETWORK" });
  });
});

describe("an invitation", () => {
  it.each(["accept", "decline"] as const)("is answered: %s", async (answer) => {
    const { api, sent } = fakeApi({});
    await answerInvitation(api, "i1", answer, "key-1");
    expect(sent).toEqual([{ what: `POST /v1/organization-invitations/${answer}`, key: "key-1", body: { invitationId: "i1" } }]);
  });
  it.each([["it has expired", refusal(400, "INVITATION_EXPIRED"), "INVITATION_EXPIRED"], ["there is no connection", offline(), "NETWORK"]])("stays when %s", async (_, answer, reason) => {
    await expect(answerInvitation(fakeApi(answer).api, "i1", "accept", "k")).rejects.toMatchObject({ reason });
    await expect(answerInvitation(fakeApi(answer).api, "i1", "decline", "k")).rejects.toMatchObject({ reason });
  });
});

describe("leaving", () => {
  it("ends the membership", async () => {
    const { api, sent } = fakeApi({});
    await leaveOrganization(api, "o1", "key-1");
    expect(sent).toEqual([{ what: "POST /v1/organizations/o1/leave", key: "key-1" }]);
  });
  it.each([refusal(404, "NOT_FOUND"), refusal(400, "NOT_A_MEMBER")])("is done if the person left before", async (answer) => {
    await expect(leaveOrganization(fakeApi(answer).api, "o1", "k")).resolves.toBeUndefined();
  });
  it.each([["for the last administrator", refusal(400, "LAST_ORGANIZATION_ADMIN"), "LAST_ORGANIZATION_ADMIN"], ["without a connection", offline(), "NETWORK"]])("fails %s", async (_, answer, reason) => {
    await expect(leaveOrganization(fakeApi(answer).api, "o1", "k")).rejects.toMatchObject({ reason });
  });
});
