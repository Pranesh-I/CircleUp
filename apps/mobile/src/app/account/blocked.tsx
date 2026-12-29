import { View } from "react-native";
import { api } from "@/auth";
import { Problem, Screen } from "@/expenses/parts";
import { unblock } from "@/groups/block";
import { unwrap } from "@/lib/api/client";
import { Button, Card, Empty, ErrorNote, Loading, Row, Text } from "@/ui/parts";
import { toast } from "@/ui/toasts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

export default function Blocked() {
  const { data, error, reload } = useData("blocks", async () => (await unwrap(api.GET("/v1/me/blocks"))).accounts);
  return (
    <Screen reload={reload}>
      <Text>You do not see the chat messages of these people, and their invitations do not appear in CircleUp.</Text>
      <Problem error={error} onRetry={reload} />
      {!data && !error && <Loading />}
      {data && (
        <Card>
          {data.length === 0 && <Empty icon="block">You have not blocked anybody. You can do that in a chat, in the list of members, or at an invitation.</Empty>}
          {data.map(({ accountId, displayName }) => <Person key={accountId} accountId={accountId} name={displayName || "Unknown person"} onDone={() => void reload()} />)}
        </Card>
      )}
    </Screen>
  );
}

function Person({ accountId, name, onDone }: { accountId: string; name: string; onDone: () => void }) {
  const free = useAction((id: string, key) => unblock(id, key));
  return (
    <View>
      <Row
        title={name}
        end={<Button kind="ordinary" label="Unblock" spoken={`Unblock ${name}`} busyLabel="Unblocking" isBusy={free.isPending} onPress={() => void free.run(accountId, () => { toast(`${name} is no longer blocked.`); onDone(); })} />}
      />
      <ErrorNote error={free.error} />
    </View>
  );
}
