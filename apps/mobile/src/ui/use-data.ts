import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { AppState } from "react-native";

/**
 * What a screen shows. Read again whenever the screen or the app comes back to the front, and every `everyMs` while it is there.
 * `key` names what is read. An earlier, slower answer never replaces a later one, and a failure keeps what is already shown.
 */
export function useData<T>(key: string, load: () => Promise<T>, everyMs?: number) {
  const [state, setState] = useState<{ key: string; data?: T; error?: unknown }>({ key });
  const latest = useRef(0);
  const loader = useRef(load);
  loader.current = load;

  const reload = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const data = await loader.current();
      if (mine === latest.current) setState({ key, data });
    } catch (error) {
      if (mine === latest.current) setState((before) => ({ key, data: before.key === key ? before.data : undefined, error }));
    }
  }, [key]);

  useFocusEffect(useCallback(() => {
    void reload();
    const back = AppState.addEventListener("change", (now) => { if (now === "active") void reload(); });
    const timer = everyMs ? setInterval(() => { if (AppState.currentState === "active") void reload(); }, everyMs) : undefined;
    return () => {
      latest.current += 1; // Nothing that arrives later counts.
      back.remove();
      clearInterval(timer);
    };
  }, [reload, everyMs]));

  const current = state.key === key ? state : { key };
  return { data: current.data as T | undefined, error: (current as { error?: unknown }).error, reload };
}
