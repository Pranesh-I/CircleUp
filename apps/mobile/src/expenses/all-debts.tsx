import { api } from "@/auth";
import { Loading, Text } from "@/ui/parts";
import { useData } from "@/ui/use-data";
import { DebtList } from "./debt-list";
import { loadAllDebts } from "./debts";
import { Problem, Screen } from "./parts";

/** M15, the whole content of the tab "Debts". It is the only way to their debts for somebody who has left a group. */
export function AllDebts() {
  const { data, error, reload } = useData("debts", () => loadAllDebts(api));
  return (
    <Screen reload={reload}>
      <Text kind="extra">What you and others owe each other, also in groups that you have left. CircleUp keeps the record. It moves no money.</Text>
      <Problem error={error} onRetry={reload} />
      {!data && !error && <Loading />}
      {data && <DebtList groups={data} reload={reload} empty="You owe nothing, and nobody owes you anything." />}
    </Screen>
  );
}
