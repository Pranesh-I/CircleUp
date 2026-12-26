import type { Metadata } from "next";
import { Badge, ButtonLink, Card, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { asMember } from "@/server/member";
import { ContactForm, NameForm, VerifyContact } from "./forms";
import { SignOutEverywhere } from "./sign-out-everywhere";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const { account, organizations } = await asMember("/profile", async (api) => {
    const [me, list] = await Promise.all([
      unwrap(api.GET("/v1/me")),
      // Names only. The profile stays usable without them.
      unwrap(api.GET("/v1/organizations")).catch(() => undefined),
    ]);
    if (!me.account) throw new Error("the API returned no account");
    return { account: me.account, organizations: list?.organizations ?? [] };
  });
  const nameOf = (id: string) => organizations.find((o) => o.organizationId === id)?.name ?? "Unknown organization";
  const hasVerifiedContact = account.contacts.some((c) => c.verified);

  return (
    <>
      <PageHeader title="Your profile" action={<Badge>Account active</Badge>}>
        {!hasVerifiedContact && "Verify an email address or phone number to join groups."}
      </PageHeader>

      <Card title="Name">
        <NameForm displayName={account.displayName} />
      </Card>

      <Card title="Email and phone">
        <ul className="mb-5 divide-y divide-line">
          {account.contacts.map((contact) => (
            <li key={contact.contactId} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="break-all">{contact.address}</span>
                <Badge>{contact.verified ? "Verified" : "Not verified"}</Badge>
              </div>
              {!contact.verified && <VerifyContact contactId={contact.contactId} address={contact.address} />}
            </li>
          ))}
        </ul>
        <ContactForm />
      </Card>

      <Card title="Organizations">
        {account.organizations.length === 0 ? <p className="text-muted">You do not belong to an organization.</p> : (
          <ul className="divide-y divide-line">
            {account.organizations.map((membership) => (
              <li key={membership.organizationId} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span className="break-words">{nameOf(membership.organizationId)}</span>
                <Badge>{membership.role === "ORGANIZATION_ROLE_ADMIN" ? "Administrator" : "Member"}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Debts">
        <p className="mb-3 text-muted">What you and others owe each other, in all groups together.</p>
        <ButtonLink href="/debts" variant="secondary">See your debts</ButtonLink>
      </Card>

      <Card title="Age">
        <p className="text-muted">You declared your own date of birth when you registered. CircleUp has not verified it.</p>
      </Card>

      <Card title="Devices">
        <p className="mb-3 text-muted">Did you lose a phone, or forget to sign out somewhere? End every session at once.</p>
        <SignOutEverywhere />
      </Card>

      <Card title="Delete account">
        <p className="mb-3 text-muted">Deletes your profile, photos and memberships for good. You can read first what goes and what stays.</p>
        <ButtonLink href="/profile/delete" variant="secondary">Delete account</ButtonLink>
      </Card>
    </>
  );
}
