import { api, signOut } from "@/auth";
import { unwrap } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { sharing } from "@/location";
import { Button, ErrorNote, Face, Loading, Page, Row } from "@/ui/parts";
import { registration } from "@/push";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

/** Removing this phone needs the session, but a slow network must not hold up signing out. */
const signOutHere = async (isSure: boolean) => {
  // Otherwise the last position would stay visible until its time is up.
  if (!isSure && !(await sharing.stopAll())) throw new ApiError(400, "STILL_SHARING", "We could not stop sharing your location, so others may still see your last position until the time is up. Try again, or sign out anyway.");
  await Promise.race([registration.stop(), new Promise((resolve) => setTimeout(resolve, 3_000))]);
  await signOut();
};

export default function Profile() {
  const { data, error } = useData("me", () => unwrap(api.GET("/v1/me")));
  const leave = useAction(signOutHere);
  const account = data?.account;
  const isStillSharing = (leave.error as ApiError | undefined)?.reason === "STILL_SHARING";
  return (
    <Page>
      <ErrorNote error={error} />
      {!data && !error && <Loading />}
      {account && <Row title={account.displayName} extra={account.contacts.map((one) => one.address).join("\n")} face={<Face accountId={account.accountId} name={account.displayName} />} />}
      <ErrorNote error={leave.error} />
      <Button kind="ordinary" label="Sign out" busyLabel="Signing out" isBusy={leave.isPending} onPress={() => void leave.run(false)} />
      {isStillSharing && <Button kind="danger" label="Sign out anyway" isDisabled={leave.isPending} onPress={() => void leave.run(true)} />}
    </Page>
  );
}
