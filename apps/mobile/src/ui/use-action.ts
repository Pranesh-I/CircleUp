import { useRef, useState } from "react";
import { ActionKey } from "@/lib/api/client";

/**
 * One kind of write, with its pending and error state. A second press while it is pending does nothing, and repeating it after an
 * unclear outcome sends the same idempotency key.
 */
export function useAction<Input, Output>(perform: (input: Input, key: string) => Promise<Output>) {
  const [key] = useState(() => new ActionKey());
  const running = useRef(false);
  const [state, setState] = useState<{ isPending: boolean; error?: unknown }>({ isPending: false });

  async function run(input: Input, onSuccess?: (output: Output) => void): Promise<void> {
    if (running.current) return;
    running.current = true;
    setState({ isPending: true });
    try {
      const output = await perform(input, key.for(input));
      key.settle();
      setState({ isPending: false });
      onSuccess?.(output);
    } catch (error) {
      key.settle(error);
      setState({ isPending: false, error });
    } finally {
      running.current = false;
    }
  }
  return { ...state, run };
}
