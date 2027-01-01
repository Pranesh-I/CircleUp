import { useState } from "react";
import { View } from "react-native";
import { type Change, changePreferences, isOn, KINDS, loadPreferences, type Preferences, showsWords } from "@/account/notifications";
import { api } from "@/auth";
import { Problem, Screen } from "@/expenses/parts";
import { Card, ErrorNote, Loading, Switch, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

/** Counts at once, for this account and not only for this phone. */
export default function Notifications() {
  const { data, error, reload } = useData("notifications", () => loadPreferences(api));
  return (
    <Screen>
      <Text>Choose what your phones tell you. It counts for every phone where you are signed in.</Text>
      {!data && <Problem error={error} onRetry={reload} />}
      {!data && !error && <Loading />}
      {data && <Choices loaded={data} />}
    </Screen>
  );
}

function Choices({ loaded }: { loaded: Preferences }) {
  /** What was saved last, until the page is read again. */
  const [saved, setSaved] = useState<{ after: Preferences; preferences: Preferences }>();
  const preferences = saved?.after === loaded ? saved.preferences : loaded;
  const save = useAction((change: Change, key) => changePreferences(api, change, key));
  const change = (wanted: Change) => void save.run(wanted, (now) => setSaved({ after: loaded, preferences: now }));
  const hasAny = isOn(preferences);
  return (
    <Card>
      <ErrorNote error={save.error} />
      <View>
        <Switch label="Notifications on your phones" isOn={hasAny} isDisabled={save.isPending} onChange={(on) => change({ isOn: on })} />
        {KINDS.map(([kind, label]) => <Switch key={kind} label={label} isOn={hasAny && isOn(preferences, kind)} isDisabled={save.isPending || !hasAny} onChange={(on) => change({ kind, isOn: on })} />)}
        <Switch label="Show names and messages" isOn={hasAny && showsWords(preferences)} isDisabled={save.isPending || !hasAny} onChange={(on) => change({ showsWords: on })} />
      </View>
      <Text kind="extra">Without “Incoming calls” your phone rings only while CircleUp is open. Invitations, events and messages still appear in CircleUp. With “Show names and messages”, a new message shows the group, who wrote it and the words, a call shows the group and who is calling, and a payment reminder shows who asks and how much, also on the locked screen. They then pass through Google’s notification service. Without it, your phone only says that there is a new message, a call or a reminder. One group alone can be muted on its page “Members”.</Text>
    </Card>
  );
}
