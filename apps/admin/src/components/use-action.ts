"use client";

import { useRef, useState } from "react";
import { ActionKey, type ApiClient, createApiClient } from "@/lib/api/client";
import { CSRF_HEADER } from "@/lib/api/csrf";
import { useCsrfToken } from "./session";

function browserApi(csrfToken: string): ApiClient {
  return createApiClient({
    baseUrl: `${window.location.origin}/api`,
    fetch: (request) => {
      request.headers.set(CSRF_HEADER, csrfToken);
      return fetch(request);
    },
  });
}

/**
 * One kind of write, with its pending and error state. A second click while it is pending does
 * nothing, and repeating it after an unclear outcome sends the same idempotency key.
 */
export function useAction<Input, Output>(perform: (api: ApiClient, input: Input, key: string) => Promise<Output>) {
  const csrfToken = useCsrfToken();
  const [key] = useState(() => new ActionKey());
  const running = useRef(false);
  const [state, setState] = useState<{ pending: boolean; error?: unknown }>({ pending: false });

  async function run(input: Input, onSuccess?: (output: Output) => void, onFailure?: (error: unknown) => void): Promise<void> {
    if (running.current) return;
    running.current = true;
    setState({ pending: true });
    try {
      const output = await perform(browserApi(csrfToken), input, key.for(input));
      key.settle();
      setState({ pending: false });
      onSuccess?.(output);
    } catch (error) {
      key.settle(error);
      setState({ pending: false, error });
      onFailure?.(error);
    } finally {
      running.current = false;
    }
  }

  /** Forget an error that has been read. An unclear outcome still keeps its key. */
  const clear = () => setState((now) => (now.pending ? now : { pending: false }));

  return { ...state, run, clear };
}
