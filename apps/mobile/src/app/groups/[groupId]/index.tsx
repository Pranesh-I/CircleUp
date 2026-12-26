import { Redirect, useLocalSearchParams } from "expo-router";

/** A group opens on its chat. */
export default function Group() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  return <Redirect href={{ pathname: "/groups/[groupId]/chat", params: { groupId } }} />;
}
