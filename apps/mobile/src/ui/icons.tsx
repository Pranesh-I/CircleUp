import Svg, { Circle, Path, Rect } from "react-native-svg";

const DRAWN = {
  settings: <><Path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><Circle cx="16" cy="7" r="3" /><Circle cx="8" cy="17" r="3" /></>,
  home: <Path d="M3 11l9-8 9 8v10h-6v-6H9v6H3z" />,
  profile: <><Circle cx="12" cy="8" r="4" /><Path d="M4 21c1-5 4-7 8-7s7 2 8 7" /></>,
  "sign-out": <Path d="M10 3H4v18h6M9 12h12M17 8l4 4-4 4" />,
  previous: <Path d="M15 4l-8 8 8 8" />, next: <Path d="M9 4l8 8-8 8" />, add: <Path d="M12 5v14M5 12h14" />,
  members: <><Circle cx="9" cy="8" r="3.5" /><Path d="M2.5 20c.8-4 3.3-5.5 6.5-5.5s5.7 1.5 6.5 5.5M15.5 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c2 .8 3.1 2.5 3.5 5.2" /></>,
  chat: <Path d="M4 5h16v12H9l-5 4z" />, send: <Path d="M4 5l17 7-17 7 3-7zM7 12h14" />,
  photos: <><Rect x="3" y="4" width="18" height="16" rx="2" /><Circle cx="9" cy="10" r="2" /><Path d="M4 18l5-4 3 2 4-5 5 6" /></>,
  expenses: <Path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6" />,
  events: <><Rect x="3" y="5" width="18" height="16" rx="2" /><Path d="M3 10h18M8 3v4M16 3v4" /></>,
  map: <><Path d="M12 21c-5-6-7-8-7-11a7 7 0 0 1 14 0c0 3-2 5-7 11z" /><Circle cx="12" cy="10" r="2.5" /></>,
  calls: <Path d="M5 3h4l2 5-3 2c1 3 3 5 6 6l2-3 5 2v4c0 1-1 2-2 2C10 21 3 14 3 5c0-1 1-2 2-2z" />,
  camera: <><Rect x="2" y="6" width="13" height="12" rx="2" /><Path d="M15 11l7-4v10l-7-4z" /></>,
  microphone: <><Rect x="9" y="3" width="6" height="11" rx="3" /><Path d="M5 11c0 4 3 7 7 7s7-3 7-7M12 18v3" /></>,
};
export type IconName = keyof typeof DRAWN;

/** Never alone: a word or a spoken label says the same. `isOff` strikes it out. */
export function Icon({ name, size = 22, color, isOff = false }: { name: IconName; size?: number; color: string; isOff?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {DRAWN[name]}
      {isOff && <Path d="M4 4l16 16" />}
    </Svg>
  );
}
