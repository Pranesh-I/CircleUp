import NotFound from "./(admin)/not-found";
import PlainLayout from "./(plain)/layout";

/** For an address that no page has. */
export default function NoSuchPage() {
  return <PlainLayout><NotFound /></PlainLayout>;
}
