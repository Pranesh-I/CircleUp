import { useState } from "react";
import { api, signOut } from "@/auth";
import type { ApiError } from "@/lib/api/errors";
import { sharing } from "@/location";
import { Dialog } from "@/ui/forms";
import { Button, ErrorNote, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { signOutEverywhere, STILL_SHARING } from "./sign-out-everywhere";

export function SignOutEverywhereButton() {
  const [isOpen, setOpen] = useState(false);
  const leave = useAction((isSure: boolean, key) => signOutEverywhere(api, key, { stopSharing: () => sharing.stopAll(), signOut }, isSure));
  return (
    <>
      <Button kind="danger" label="Sign out on all devices" onPress={() => setOpen(true)} />
      <Dialog title="Sign out on all devices?" isOpen={isOpen} isBusy={leave.isPending} onClose={() => setOpen(false)}>
        <Text>You are signed out on every phone and in every browser, and on this phone too. You can sign in again at any time.</Text>
        <Text kind="extra">Another phone may still ring for calls until CircleUp is opened on it.</Text>
        <ErrorNote error={leave.error} />
        <Button kind="danger" label="Sign out everywhere" busyLabel="Signing out" isBusy={leave.isPending} onPress={() => void leave.run(false)} />
        {(leave.error as ApiError | undefined)?.reason === STILL_SHARING && <Button kind="danger" label="Sign out anyway" isDisabled={leave.isPending} onPress={() => void leave.run(true)} />}
      </Dialog>
    </>
  );
}
