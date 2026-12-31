import { type ComponentRef, type ReactNode, useRef, useState } from "react";
import { Modal, Pressable, StyleSheet, useWindowDimensions, View, Animated } from "react-native";
import { Icon, type IconName } from "./icons";
import { useArrival } from "./motion";
import { Text } from "./parts";
import { useColours } from "./theme";

export interface PopItem { label: string; icon: IconName; isDanger?: boolean; onSelect: () => void }
/** Small things to choose from, in a row above the actions. */
export interface PopChoice { text: string; name: string; isChosen: boolean; onSelect: () => void }
interface Place { x: number; y: number; width: number; height: number }

const WIDTH = 226;
const WIDE = 300;
const ROW = 50;

/** A few actions behind one button. The list grows out of that button, to the side with more room. `isLong` opens it when the button is held, for something that is not a button itself. */
export function PopMenu({ label, items, choices = [], isLong = false, style, children }: { label: string; items: PopItem[]; choices?: PopChoice[]; isLong?: boolean; style?: object; children: ReactNode | ((open: () => void) => ReactNode) }) {
  const button = useRef<ComponentRef<typeof View>>(null);
  const [place, setPlace] = useState<Place>();
  const open = () => button.current?.measureInWindow((x, y, width, height) => setPlace({ x, y, width, height }));
  return (
    <>
      <Pressable
        ref={button} accessibilityRole={isLong ? "text" : "button"} accessibilityLabel={label} accessibilityHint={isLong ? undefined : "Opens a menu"} hitSlop={isLong ? 0 : 6}
        accessibilityActions={isLong ? [{ name: "activate", label: "Options" }] : undefined} onAccessibilityAction={isLong ? open : undefined}
        onPress={isLong ? undefined : open} onLongPress={isLong ? open : undefined} delayLongPress={280} style={({ pressed }) => [style, pressed && { opacity: isLong ? 0.85 : 0.6 }]}
      >
        {/* eslint-disable-next-line react-hooks/refs -- Read only once it is held. */}
        {typeof children === "function" ? children(open) : children}
      </Pressable>
      {place && <List place={place} items={items} choices={choices} onClose={() => setPlace(undefined)} />}
    </>
  );
}

function List({ place, items, choices, onClose }: { place: Place; items: PopItem[]; choices: PopChoice[]; onClose: () => void }) {
  const colours = useColours();
  const screen = useWindowDimensions();
  const value = useArrival(230);
  const height = (items.length + (choices.length ? 1 : 0)) * ROW + 12;
  const width = choices.length ? WIDE : WIDTH;
  const isAbove = place.y + place.height + height + 24 > screen.height;
  const isRight = place.x > screen.width / 2 || place.x + width + 12 > screen.width;
  return (
    <Modal visible transparent statusBarTranslucent animationType="none" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close the menu" onPress={onClose} style={StyleSheet.absoluteFill} />
      <Animated.View
        accessibilityViewIsModal accessibilityRole="menu"
        style={[styles.list, {
          width,
          backgroundColor: colours.surface, borderColor: colours.line, opacity: value, transform: [{ scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }], transformOrigin: `${isRight ? "right" : "left"} ${isAbove ? "bottom" : "top"}`,
          top: isAbove ? place.y - height - 6 : place.y + place.height + 6, left: Math.max(8, isRight ? Math.min(place.x + place.width, screen.width - 8) - width : place.x),
        }]}
      >
        {choices.length > 0 && (
          <View style={styles.choices}>
            {choices.map(({ text, name, isChosen, onSelect }) => (
              <Pressable key={name} accessibilityRole="menuitem" accessibilityLabel={name} accessibilityState={{ selected: isChosen }} onPress={() => { onClose(); onSelect(); }} style={({ pressed }) => [styles.choice, (pressed || isChosen) && { backgroundColor: colours.tint }]}>
                <Text maxFontSizeMultiplier={1.2} style={styles.emoji}>{text}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {items.map(({ label, icon, isDanger, onSelect }) => (
          <Pressable key={label} accessibilityRole="menuitem" onPress={() => { onClose(); onSelect(); }} style={({ pressed }) => [styles.item, pressed && { backgroundColor: isDanger ? colours.dangerTint : colours.tint }]}>
            <Icon name={icon} size={20} color={isDanger ? colours.danger : colours.ink} /><Text kind="label" tone={isDanger ? "danger" : undefined}>{label}</Text>
          </Pressable>
        ))}
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  list: { position: "absolute", borderRadius: 14, borderWidth: 1, padding: 6, elevation: 10, shadowColor: "#14102a", shadowOpacity: 0.25, shadowRadius: 18, shadowOffset: { width: 0, height: 10 } },
  choices: { height: ROW, flexDirection: "row", alignItems: "center" },
  choice: { flex: 1, height: 46, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  emoji: { fontSize: 24, lineHeight: 32 },
  item: { height: ROW, borderRadius: 10, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 14 },
});
