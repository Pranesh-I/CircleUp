import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/ui/parts";
import { useColours } from "@/ui/theme";
import type { Quote } from "./chat";

/** The message above an answer. */
export function QuoteLine({ quote, me, onShow, onHold }: { quote: Quote; me: string | undefined; /** Undefined if the message is not loaded. */ onShow?: () => void; onHold?: () => void }) {
  const colours = useColours();
  const style = [styles.quote, { borderColor: quote.accountId ? colours.accent : colours.field }];
  if (!quote.accountId) return <View style={style}><Text kind="extra" style={{ fontStyle: "italic" }}>Message not available</Text></View>;
  const name = quote.accountId === me ? "You" : quote.name;
  const words = quote.photoId ? `📷 ${quote.text || "Photo"}` : quote.text;
  return (
    <Pressable
      accessibilityRole={onShow ? "button" : "text"} accessibilityLabel={`In reply to ${name}: ${quote.text || "Photo"}`} accessibilityHint={onShow ? "Goes to that message" : undefined}
      onPress={onShow} onLongPress={onHold} delayLongPress={280} style={style}
    >
      <Text kind="label" tone="accent" numberOfLines={1} style={styles.name}>{name}</Text>
      <Text kind="extra" numberOfLines={2}>{words}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  quote: { alignSelf: "stretch", borderLeftWidth: 4, borderRadius: 8, marginBottom: 4, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: "#786eaa22" },
  name: { fontSize: 13, lineHeight: 18 },
});
