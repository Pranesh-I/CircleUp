import { api, signOut } from "@/auth";
import { unwrap } from "@/lib/api/client";
import { Button, ErrorNote, Face, Loading, Page, Row } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

export default function Profile() {
  const { data, error } = useData("me", () => unwrap(api.GET("/v1/me")));
  const leave = useAction(signOut);
  const account = data?.account;
  return (
    <Page>
      <ErrorNote error={error} />
      {!data && !error && <Loading />}
      {account && <Row title={account.displayName} extra={account.contacts.map((one) => one.address).join("\n")} face={<Face accountId={account.accountId} name={account.displayName} />} />}
      <Button kind="ordinary" label="Sign out" busyLabel="Signing out" isBusy={leave.isPending} onPress={() => void leave.run(undefined)} />
    </Page>
  );
}
