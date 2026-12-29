import type { Metadata } from "next";
import Link from "next/link";
import { BackLink, Card, PageHeader } from "@/components/ui";
import { unwrap } from "@/lib/api/client";
import { asMember } from "@/server/member";
import { DeleteAccountForm } from "./delete-account-form";

export const metadata: Metadata = { title: "Delete account" };

export default async function DeleteAccountPage() {
  await asMember("/profile/delete", (api) => unwrap(api.GET("/v1/me")));
  return (
    <>
      <BackLink href="/profile">Profile</BackLink>
      <PageHeader title="Delete your account">
        You lose access at once and cannot undo this. We erase your data within 30 days.
      </PageHeader>

      <Card title="What is deleted">
        <ul className="list-disc space-y-1 pl-5">
          <li>Your name, date of birth, email addresses and phone numbers</li>
          <li>All photos you shared, in every group</li>
          <li>The text of all your messages</li>
          <li>Your locations and pins</li>
          <li>Your answers to events, your notifications and your part in past calls</li>
          <li>Your memberships. A group you own goes to its longest-standing member who can own it. If there is none, it closes.</li>
        </ul>
      </Card>

      <Card title="What stays, without your name">
        <ul className="list-disc space-y-1 pl-5">
          <li>Expenses and debts, with amounts and dates, because they concern other people too. Your descriptions are removed.</li>
          <li>Events you planned</li>
        </ul>
        <p className="mt-3 text-muted">
          Payments that nobody has confirmed yet are cancelled. You can <Link href="/debts" className="underline">settle your debts</Link> first.
        </p>
      </Card>

      <Card title="Confirm">
        <DeleteAccountForm />
      </Card>
    </>
  );
}
