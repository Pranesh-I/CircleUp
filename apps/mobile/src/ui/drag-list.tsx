import { type ReactNode, useEffect, useRef, useState } from "react";
import { Animated, PanResponder, StyleSheet, View } from "react-native";
import { moved, targetOf } from "./dragging";
import { Icon } from "./icons";
import { EASE, isCalm, useFollow } from "./motion";
import { usePlainColours } from "./theme";

const GAP = 16;

/** A list whose items are lifted by a handle and put somewhere else. A screen reader moves them up and down instead. `render` gets the handle. */
export function DragList<Item>({ items, keyOf, nameOf, render, onMove }: { items: Item[]; keyOf: (item: Item) => string; nameOf: (item: Item) => string; render: (item: Item, handle: ReactNode) => ReactNode; onMove: (items: Item[]) => void }) {
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [drag, setDrag] = useState<{ key: string; by: number }>();
  const from = items.findIndex((item) => keyOf(item) === drag?.key);
  const sizes = items.map((item) => (heights[keyOf(item)] ?? 0) + GAP);
  const to = drag && from >= 0 ? targetOf(sizes, from, drag.by) : -1;
  return (
    <View style={{ gap: GAP }}>
      {items.map((item, i) => {
        const key = keyOf(item);
        const isLifted = i === from;
        const shift = isLifted || from < 0 ? 0 : i > from && i <= to ? -sizes[from]! : i < from && i >= to ? sizes[from]! : 0;
        const put = (target: number) => { if (target !== i && target >= 0 && target < items.length) onMove(moved(items, i, target)); };
        return (
          <Place key={key} by={isLifted ? drag!.by : shift} isLifted={isLifted} isDragging={from >= 0} onHeight={(height) => setHeights((now) => (now[key] === height ? now : { ...now, [key]: height }))}>
            {render(item, <Handle name={nameOf(item)} onDrag={(by) => setDrag({ key, by })} onDrop={(by) => { setDrag(undefined); if (by !== undefined) put(targetOf(sizes, i, by)); }} onStep={(step) => put(i + step)} />)}
          </Place>
        );
      })}
    </View>
  );
}

function Place({ by, isLifted, isDragging, onHeight, children }: { by: number; isLifted: boolean; isDragging: boolean; onHeight: (height: number) => void; children: ReactNode }) {
  const [y] = useState(() => new Animated.Value(0));
  const lift = useFollow(isLifted, 180);
  useEffect(() => {
    // The lifted one follows the finger. The others make room, and at the end everything is already where it belongs.
    if (isLifted || !isDragging || isCalm()) y.setValue(by);
    else Animated.timing(y, { toValue: by, duration: 220, easing: EASE, useNativeDriver: true }).start();
  }, [y, by, isLifted, isDragging]);
  return (
    <Animated.View onLayout={(event) => onHeight(event.nativeEvent.layout.height)} style={{ zIndex: isLifted ? 5 : 0, transform: [{ translateY: y }, { scale: lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] }) }] }}>
      <Animated.View pointerEvents="none" style={[styles.shade, { opacity: lift }]} />
      {children}
    </Animated.View>
  );
}

function Handle({ name, onDrag, onDrop, onStep }: { name: string; onDrag: (by: number) => void; onDrop: (by: number | undefined) => void; onStep: (step: 1 | -1) => void }) {
  const colours = usePlainColours();
  const tell = useRef({ onDrag, onDrop });
  useEffect(() => { tell.current = { onDrag, onDrop }; });
  // eslint-disable-next-line react-hooks/refs -- Read only while a finger moves.
  const [pan] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: () => tell.current.onDrag(0),
    onPanResponderMove: (_, { dy }) => tell.current.onDrag(dy),
    onPanResponderRelease: (_, { dy }) => tell.current.onDrop(dy),
    onPanResponderTerminate: () => tell.current.onDrop(undefined),
  }));
  return (
    <View
      {...pan.panHandlers} accessible accessibilityRole="adjustable" accessibilityLabel={`Move ${name}`} accessibilityHint="Changes the order of your groups"
      accessibilityActions={[{ name: "increment", label: "Up" }, { name: "decrement", label: "Down" }]} onAccessibilityAction={({ nativeEvent }) => onStep(nativeEvent.actionName === "increment" ? -1 : 1)}
      style={[styles.handle, { backgroundColor: colours.surface }]}
    >
      <Icon name="grip" size={22} color={colours.ink} />
    </View>
  );
}

const styles = StyleSheet.create({
  handle: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  shade: { position: "absolute", left: 6, right: 6, top: 10, bottom: -10, borderRadius: 24, backgroundColor: "#14102a40" },
});
