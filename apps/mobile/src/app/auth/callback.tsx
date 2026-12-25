import { Redirect } from "expo-router";
import { useSessionState } from "@/auth";

/**
 * The sign-in page returns here. `signIn` reads the answer itself; this screen never uses the address. The home screen is closed
 * until `signIn` is done, so until then the person goes back to the sign-in screen, which shows that it is at work.
 */
export default function Callback() {
  return <Redirect href={useSessionState() === "signed-in" ? "/" : "/sign-in"} />;
}
