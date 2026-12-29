"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { AnswerInvitation } from "@/components/answer-invitation";
import { ErrorNotice } from "@/components/error-notice";
import { forgetLinkToken, useLinkToken } from "@/components/link-token";
import { Button, ButtonLink, Card, HardLink, PageHeader } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { Time } from "@/components/time";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { countMembers } from "@/lib/format";
import { loginHref } from "@/lib/return-to";

const FINAL = new Set(["INVITATION_INVALID", "INVITATION_EXPIRED"]);

export function InvitationFromLink({ state }: { state: "signed-out" | "unregistered" | "active" }) {
  const token = useLinkToken("group-invitation");
  const [answer, setAnswer] = useState<"accepted" | "declined">();

  if (answer === "declined") {
    return (
      <>
        <PageHeader title="Invitation declined">You did not join the group.</PageHeader>
        <ButtonLink href="/groups">Go to your groups</ButtonLink>
      </>
    );
  }
  if (answer === "accepted") return <PageHeader title="Joining the group…" />;
  if (token === undefined) return <PageHeader title="Opening your invitation…" />;
  if (token === null) {
    return (
      <>
        <PageHeader title="No invitation found">Open the complete link that you received.</PageHeader>
        <ButtonLink href="/" variant="secondary">Go to the start page</ButtonLink>
      </>
    );
  }
  if (state === "signed-out") {
    return (
      <>
        <PageHeader title="You are invited to a group">Sign in to see who invited you and to answer.</PageHeader>
        <HardLink href={loginHref("/invite")}>Sign in to continue</HardLink>
      </>
    );
  }
  if (state === "unregistered") {
    return (
      <>
        <PageHeader title="Set up your account first">
          You need a CircleUp account to join a group. We keep this invitation for you in this tab.
        </PageHeader>
        <ButtonLink href="/onboarding">Set up my account</ButtonLink>
      </>
    );
  }
  return (
    <Preview
      // Another link in the same tab is another invitation.
      key={token} token={token}
      onAnswered={(value) => {
        setAnswer(value);
        forgetLinkToken("group-invitation");
      }}
    />
  );
}

function Preview({ token, onAnswered }: { token: string; onAnswered: (answer: "accepted" | "declined") => void }) {
  const [preview, setPreview] = useState<Schemas["ResolveInvitationResponse"]>();
  const { run, pending, error } = useAction((api, value: string, key) => unwrap(
    api.POST("/v1/invitations/resolve", { params: { header: withKey(key) }, body: { token: value } }),
  ));
  const resolve = useEffectEvent(() => run(token, setPreview));
  useEffect(() => { void resolve(); }, []);

  if (error) {
    const isFinal = error instanceof ApiError && FINAL.has(error.reason);
    return (
      <>
        <PageHeader title="We could not open this invitation" />
        <ErrorNotice error={error} />
        {isFinal
          ? <ButtonLink href="/groups" variant="secondary">Go to your groups</ButtonLink>
          : <Button onClick={() => run(token, setPreview)} disabled={pending}>Try again</Button>}
      </>
    );
  }
  if (!preview?.invitation) return <PageHeader title="Opening your invitation…" />;
  const { invitation, memberCount } = preview;
  return (
    <>
      <PageHeader title={`Join ${invitation.groupName}?`}>
        {invitation.inviterDisplayName || "An unknown member"} invited you. The group has {countMembers(memberCount)}.
      </PageHeader>
      <Card>
        <p className="mb-4 text-muted">
          Members will see your name. The invitation expires <Time at={invitation.expireTime} />.
        </p>
        <AnswerInvitation credential={{ token }} groupName={invitation.groupName} onAnswered={onAnswered} />
      </Card>
    </>
  );
}
