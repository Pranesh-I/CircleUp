import { useState } from "react";
import { signOut } from "@/auth";
import { ApiError } from "@/lib/api/errors";
import { sharing } from "@/location";
import { registration } from "@/push";
import { Dialog } from "./forms";
import { Button, ErrorNote, Text } from "./parts";
import { useAction } from "./use-action";

/** Removing this phone needs the session, but a slow network must not hold up signing out. */
const signOutHere = async (isSure: boolean) => {
  // Otherwise the last position would stay visible until its time is up.
  if (!isSure && !(await sharing.stopAll())) throw new ApiError(400, "STILL_SHARING", "We could not stop sharing your location, so others may still see your last position until the time is up. Try again, or sign out anyway.");
  await Promise.race([registration.stop(), new Promise((resolve) => setTimeout(resolve, 3_000))]);
  await signOut();
};

/** Asks first: the button is always there, and easy to hit by mistake. */
export function useSignOut() {
  const [isOpen, setOpen] = useState(false);
  const leave = useAction(signOutHere);
  const isStillSharing = (leave.error as ApiError | undefined)?.reason === "STILL_SHARING";
  const dialog = (
    <Dialog title="Sign out?" isOpen={isOpen} isBusy={leave.isPending} onClose={() => setOpen(false)}>
      <Text>This phone stops sharing your location, and no longer rings for calls. You can sign in again at any time.</Text>
      <ErrorNote error={leave.error} />
      <Button label="Sign out" busyLabel="Signing out" isBusy={leave.isPending} onPress={() => void leave.run(false, () => setOpen(false))} />
      {isStillSharing && <Button kind="danger" label="Sign out anyway" isDisabled={leave.isPending} onPress={() => void leave.run(true, () => setOpen(false))} />}
    </Dialog>
  );
  return { ask: () => setOpen(true), dialog };
}
