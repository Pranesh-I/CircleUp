import { StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, G, Path, Pattern, Rect } from "react-native-svg";
import { useColours } from "@/ui/theme";

const LINES = [
  "M104 24h32v22h-19l-9 8v-8h-4zM112 33h16M112 39h10", "M196 26h34v26h-34zM196 45l10-9 8 7 6-5 10 8", "M62 92c8-9 11-15 11-20a11 11 0 1 0-22 0c0 5 3 11 11 20z", "M146 82v28M146 82l16-4v26",
  "M208 88l5 10 11 1-8 8 2 11-10-5-10 5 2-11-8-8 11-1z", "M20 146h30v24H20zM20 154h30M28 141v8M42 141v8", "M92 140h26v13a13 13 0 0 1-26 0zM118 144h6a6 6 0 0 1 0 12h-6M98 134c0-5 4-4 4-9M109 134c0-5 4-4 4-9",
  "M176 152c-9-6-14-11-14-17a8 8 0 0 1 14-4 8 8 0 0 1 14 4c0 6-5 11-14 17z", "M222 142l22 28h-44zM222 170v-14M214 170l8-14 8 14", "M40 202l5 5-5 5M56 202c0 14-6 22-18 28M30 214h36",
  "M110 204v34l5-3 5 3 5-3 5 3v-34l-5 3-5-3-5 3zM115 216h10M115 223h10", "M170 208h6l4 9-5 3a20 20 0 0 0 9 9l3-5 9 4v6c0 2-2 3-4 3-13-2-23-12-24-25 0-2 1-4 2-4z", "M220 222c3 4 9 4 12 0",
];
const CIRCLES = [[34, 36, 13], [46, 42, 13], [62, 72, 4], [142, 110, 4.5], [158, 104, 4.5], [48, 216, 22], [226, 218, 14]] as const;

/** Small things that friends do together, in the colour of the group. Very light, so that it never competes with the words. */
export function ChatPattern() {
  const { page, accent } = useColours();
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { backgroundColor: page }]}>
      <Svg width="100%" height="100%" opacity={0.09}>
        <Defs>
          <Pattern id="chat" width={260} height={260} patternUnits="userSpaceOnUse">
            <G fill="none" stroke={accent} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              {LINES.map((d) => <Path key={d} d={d} />)}
              {CIRCLES.map(([cx, cy, r]) => <Circle key={`${cx} ${cy}`} cx={cx} cy={cy} r={r} />)}
            </G>
          </Pattern>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#chat)" />
      </Svg>
    </View>
  );
}
