import { useLocalSearchParams } from "expo-router";
import { useRef } from "react";
import { api } from "@/auth";
import { describePayment, loadPayments, paymentStatus } from "@/expenses/load";
import { Badge, Problem, Screen } from "@/expenses/parts";
import { formatTime } from "@/lib/format";
import { Button, Loading, Row, Text } from "@/ui/parts";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

export default function Payments() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const pages = useRef(1);
  const { data, error, reload } = useData(groupId, () => loadPayments(api, groupId, pages.current));
  const more = useAction(async () => {
    pages.current += 1;
    await reload();
  });
  return (
    <Screen title="Payments" reload={reload}>
      <Text kind="extra">Payments that people recorded. They were made outside CircleUp.</Text>
      <Problem error={error} onRetry={reload} />
      {!data && !error && <Loading />}
      {data?.settlements.length === 0 && <Text>There are no payments yet.</Text>}
      {data?.settlements.map((settlement) => (
        <Row
          key={settlement.settlementId} title={describePayment(settlement, data.me, data.names)} extra={`Recorded ${formatTime(settlement.createTime)}`}
          end={<Badge>{paymentStatus(settlement.status)}</Badge>}
        />
      ))}
      {data?.hasMore && <Button kind="ordinary" label="Show more" busyLabel="Loading" isBusy={more.isPending} onPress={() => void more.run(undefined)} />}
    </Screen>
  );
}
