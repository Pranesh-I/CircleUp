import { type NativeModule, requireOptionalNativeModule } from "expo";
import type { Incoming } from "./incoming";

/** `join`: the person pressed Accept. `open`: the person tapped the notification. */
export type Answer = Incoming & { action: "join" | "open" };

declare class CallsModule extends NativeModule<{ onAnswer: (answer: Answer) => void }> {
  prepare(): void;
  stop(callId: string): void;
  takeAnswer(): Answer | null;
  mayFillScreen(): boolean;
  openScreenSettings(): void;
}

/** modules/incoming-call, only on Android. It rings while the app is closed or behind another one. */
export const nativeCalls = requireOptionalNativeModule<CallsModule>("CircleUpCalls");
