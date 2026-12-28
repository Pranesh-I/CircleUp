import type { Metadata } from "next";
import { Filter } from "@/components/filter";
import { NotAllowed } from "@/components/not-allowed";
import { Outcome } from "@/components/outcome";
import { Person } from "@/components/person";
import { Status } from "@/components/status";
import { Suspension } from "@/components/suspension";
import { Table } from "@/components/table";
import { Empty, PageHeader, Pagination } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { formatTime } from "@/lib/format";
import { ACCOUNT_STATUS, labelOf, optionsOf, valueIn } from "@/lib/labels";
import { textIn, withQuery } from "@/lib/return-to";
import { asAdmin, unlessRefused } from "@/server/admin";
import { administeredOrganizations } from "@/server/organizations";

export const metadata: Metadata = { title: "Users" };

export default async function AccountsPage({ searchParams }: PageProps<"/accounts">) {
  const query = await searchParams;
  const [text, organizationId, pageToken] = [textIn(query, "q").trim().slice(0, 100), textIn(query, "organization"), textIn(query, "page")];
  const status = valueIn(ACCOUNT_STATUS, textIn(query, "status"));
  const found = await asAdmin(withQuery("/accounts", query), async (api, admin) => {
    const loaded = await unlessRefused(Promise.all([
      unwrap(api.GET("/v1/admin/accounts", { params: { query: { pageSize: 25, ...(text && { query: text }), ...(organizationId && { organizationId }), ...(status && { status }), ...(pageToken && { pageToken }) } } })),
      administeredOrganizations(api, admin),
    ]));
    return loaded && { ...loaded[0], organizations: loaded[1], admin };
  });
  if (!found) return <NotAllowed />;
  const { accounts, nextPageToken, organizations, admin } = found;
  const names = new Map(organizations.map((o) => [o.organizationId, o.name]));
  const filter = { ...(text && { q: text }), ...(organizationId && { organization: organizationId }), ...(status && { status }) };
  return (
    <Outcome>
      <PageHeader title="Users">{admin.isPlatform ? "Everybody who has registered. The oldest accounts come first." : "The members of what you administer. The oldest accounts come first."}</PageHeader>
      <Filter
        key={JSON.stringify(filter)} path="/accounts" action="Search"
        fields={[
          { name: "q", label: admin.isPlatform ? "Name, or a whole email address or phone number" : "Name", value: text },
          ...(organizations.length > 1 && !admin.isPlatform ? [{ name: "organization", label: "Organization", value: organizationId, options: [{ value: "", label: "All" }, ...organizations.map((o) => ({ value: o.organizationId, label: o.name }))] }] : []),
          { name: "status", label: "Status", value: status ?? "", options: [{ value: "", label: "All" }, ...optionsOf(ACCOUNT_STATUS)] },
        ]}
      />
      {accounts.length === 0 && <Empty icon="person">{Object.keys(filter).length > 0 || pageToken ? "Nobody fits this search." : "There is no account yet."}</Empty>}
      {accounts.length > 0 && (
        <Table
          label="Users" columns={["User", "Status", ...(admin.isPlatform ? [] : ["Organizations"]), "Registered", ...(admin.isPlatform ? ["Action"] : [])]}
          rows={accounts.map((account) => ({
            key: account.accountId,
            cells: [
              <Person key="name" accountId={account.accountId} name={account.accountId === admin.accountId ? `${account.displayName} (you)` : account.displayName || "No name"} note={admin.isPlatform ? account.contacts.map((c) => c.address).join(", ") || "No contacts" : undefined} />,
              <Status key="status" {...labelOf(ACCOUNT_STATUS, account.status)} />,
              ...(admin.isPlatform ? [] : [account.organizations.map((o) => names.get(o.organizationId) ?? "Unknown").join(", ") || "None"]), formatTime(account.createTime),
              ...(admin.isPlatform ? [account.accountId === admin.accountId || account.status === "ACCOUNT_STATUS_DELETED" ? "None" : <Suspension key="action" what="account" id={account.accountId} name={account.displayName || "No name"} isSuspended={account.status === "ACCOUNT_STATUS_SUSPENDED"} isInList />] : []),
            ],
          }))}
        />
      )}
      <Pagination path="/accounts" query={filter} current={pageToken || undefined} next={nextPageToken} />
    </Outcome>
  );
}
