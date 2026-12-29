import { View } from "react-native";
import { useColours } from "@/ui/theme";

/** `value` is from 0 to 1. The words that say the same stand beside it. */
export function ProgressBar({ label, value }: { label: string; value: number }) {
  const colours = useColours();
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <View
      accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={{ height: 10, borderRadius: 5, borderWidth: 1, borderColor: colours.field, backgroundColor: colours.surface, overflow: "hidden" }}
    >
      <View style={{ height: "100%", width: `${percent}%`, backgroundColor: colours.accent }} />
    </View>
  );
}
