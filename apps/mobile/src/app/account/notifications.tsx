import { useState } from "react";
import { View } from "react-native";
import { type Change, changePreferences, isOn, KINDS, loadPreferences, type Preferences } from "@/account/notifications";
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
      </View>
      <Text kind="extra">Without “Incoming calls” your phone rings only while CircleUp is open. Invitations, events and messages still appear in CircleUp. New messages come once for each group, until you open its chat.</Text>
    </Card>
  );
}
