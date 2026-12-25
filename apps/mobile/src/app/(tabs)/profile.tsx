import { api, signOut } from "@/auth";
import { unwrap } from "@/lib/api/client";
import { Button, ErrorNote, Face, Loading, Page, Row } from "@/ui/parts";
import { registration } from "@/push";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

/** Removing this phone needs the session, but a slow network must not hold up signing out. */
const signOutHere = async () => {
  await Promise.race([registration.stop(), new Promise((resolve) => setTimeout(resolve, 3_000))]);
  await signOut();
};

export default function Profile() {
  const { data, error } = useData("me", () => unwrap(api.GET("/v1/me")));
  const leave = useAction(signOutHere);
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
