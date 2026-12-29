import { useState } from "react";
import { useAction } from "@/ui/use-action";
import { useData } from "@/ui/use-data";

/**
 * What a form starts with. useData reads again whenever the app comes back to the front. A form must not follow that: its old entries
 * would be saved with the new version, over somebody else's change. So the first answer stays until `startAgain`, which gives the form a
 * new `turn` to use as its key.
 */
export function useFormData<T>(key: string, load: () => Promise<T>) {
  const { data, error, reload } = useData(key, load);
  const [opened, setOpened] = useState<{ data: T; turn: number }>();
  const again = useAction(load);
  if (data !== undefined && !opened) setOpened({ data, turn: 0 });
  return {
    data: opened?.data, turn: opened?.turn ?? 0, error: opened ? undefined : error, reload,
    startAgain: () => void again.run(undefined, (fresh) => setOpened((before) => ({ data: fresh, turn: (before?.turn ?? 0) + 1 }))),
    isStarting: again.isPending, startError: again.error,
  };
}
