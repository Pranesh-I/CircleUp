import type { Metadata } from "next";
import { Icon } from "@/components/icon";
import Link from "@/components/link";
import { Card, PageHeader } from "@/components/ui";
import { SECTIONS } from "@/lib/sections";
import { asAdmin } from "@/server/admin";
import { administeredOrganizations } from "@/server/organizations";

export const metadata: Metadata = { title: "Start" };

/** Says what this person administers, so that a missing action or an empty list is no riddle. */
export default async function StartPage() {
  const { admin, organizations } = await asAdmin("/start", async (api, me) => ({ admin: me, organizations: me.organizations.length > 0 ? await administeredOrganizations(api, { ...me, isPlatform: false }) : [] }));
  return (
    <>
      <PageHeader title={`Hello, ${admin.name}`}>{admin.isPlatform ? "You are a platform administrator." : "You are an administrator of an organization."}</PageHeader>
      <Card title="What you administer">
        <ul className="list-disc space-y-1 pl-5">
          {admin.isPlatform && <li>CircleUp as a whole: the rules for everybody and for regions, all accounts, groups and organizations, and reports from groups without an organization</li>}
          {organizations.map((o) => <li key={o.organizationId}><strong className="font-medium">{o.name}</strong>: its rules, members, groups and reports</li>)}
        </ul>
      </Card>
      {SECTIONS.length > 0 && (
        <Card title="Where to go">
          <ul>
            {SECTIONS.map(({ href, label, icon, about }) => (
              <li key={href} className="border-b border-line last:border-0">
                <Link href={href} className="flex min-h-16 items-center gap-4 rounded-md px-2 py-2 hover:bg-tint">
                  <Icon name={icon} />
                  <span className="min-w-0 flex-1"><span className="block font-medium">{label}</span><span className="block text-sm text-muted">{about}</span></span>
                  <Icon name="next" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
