import type { Metadata } from "next";
import { Face } from "@/components/face";
import { Facts } from "@/components/facts";
import Link from "@/components/link";
import { Decode } from "@/components/moving-text";
import { NotAllowed } from "@/components/not-allowed";
import { Outcome } from "@/components/outcome";
import { Status } from "@/components/status";
import { Suspension } from "@/components/suspension";
import { BackLink, ButtonLink, Card, Notice, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { ACCOUNT_STATUS, labelOf } from "@/lib/labels";
import { asAdmin, unlessRefused } from "@/server/admin";
import { administeredOrganizations } from "@/server/organizations";

export const metadata: Metadata = { title: "User" };

export default async function AccountPage({ params }: PageProps<"/accounts/[accountId]">) {
  const { accountId } = await params;
  const found = await asAdmin(`/accounts/${encodeURIComponent(accountId)}`, async (api, admin) => {
    const loaded = await unlessRefused(Promise.all([unwrap(api.GET("/v1/admin/accounts/{accountId}", { params: { path: { accountId } } })), administeredOrganizations(api, admin)]));
    return loaded?.[0].account && { account: loaded[0].account, organizations: loaded[1], admin };
  });
  if (!found) return <NotAllowed />;
  const { account, organizations, admin } = found;
  const names = new Map(organizations.map((o) => [o.organizationId, o.name]));
  const name = account.displayName || "No name";
  const isMe = account.accountId === admin.accountId;
  const isDeleted = account.status === "ACCOUNT_STATUS_DELETED";
  return (
    <Outcome key={accountId}>
      <BackLink href="/accounts">Users</BackLink>
      <PageHeader title={<span className="flex items-center gap-3"><Face name={name} /><span className="min-w-0 break-words"><Decode>{isMe ? `${name} (you)` : name}</Decode></span></span>} />
      <Card title="Details">
        <Facts facts={[
          ["Status", <Status key="status" {...labelOf(ACCOUNT_STATUS, account.status)} />],
          ["Registered", formatTime(account.createTime)],
          ["Contacts", admin.isPlatform && (account.contacts.length > 0 ? <ul>{account.contacts.map((c) => <li key={c.contactId}>{c.address}{!c.verified && " (not verified)"}</li>)}</ul> : "None")],
          ["Role", account.platformRole === "PLATFORM_ROLE_ADMIN" && "Administrator of CircleUp"],
          ["Organizations", !admin.isPlatform && (account.organizations.length > 0 ? (
            <ul>{account.organizations.map((o) => (
              <li key={o.organizationId}><Link href={`/organizations/${o.organizationId}`} className="inline-flex min-h-11 items-center text-accent underline">{names.get(o.organizationId) ?? "Unknown"}</Link>{o.role === "ORGANIZATION_ROLE_ADMIN" && " (administrator)"}</li>
            ))}</ul>
          ) : "None")],
          ["Account ID", account.accountId],
        ]} />
      </Card>
      <Card title="What you can do">
        {!admin.isPlatform && <Notice>Only platform administrators can suspend an account. You can end the membership in your organization, or suspend a group.</Notice>}
        {admin.isPlatform && isMe && <Notice>You cannot suspend your own account.</Notice>}
        {admin.isPlatform && isDeleted && <Notice>This account was deleted. Nothing can be changed.</Notice>}
        <div className="flex flex-wrap gap-3">
          {admin.isPlatform && !isMe && !isDeleted && <Suspension what="account" id={account.accountId} name={name} isSuspended={account.status === "ACCOUNT_STATUS_SUSPENDED"} />}
          <ButtonLink href={`/audit?about=${account.accountId}`} variant="secondary">Audit log of this account</ButtonLink>
        </div>
      </Card>
    </Outcome>
  );
}
