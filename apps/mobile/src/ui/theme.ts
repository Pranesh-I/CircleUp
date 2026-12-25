import { useColorScheme } from "react-native";

/** docs/design/tokens.css; a test compares the two. */
export const light = {
  page: "#ffffff", side: "#eef5f4", ink: "#10262b", muted: "#48606a", line: "#cfdcdd", field: "#48606a", accent: "#0a5a66", onAccent: "#ffffff",
  tint: "#d9ecec", warn: "#8a4b00", warnTint: "#fdeed3", danger: "#a8242f", dangerTint: "#fbe9ea",
};
export const dark: typeof light = {
  page: "#0f1b1f", side: "#15262b", ink: "#e6f0f1", muted: "#a5bbc0", line: "#2c4249", field: "#a5bbc0", accent: "#83d0d6", onAccent: "#06282d",
  tint: "#1c3f46", warn: "#ffcf87", warnTint: "#3d2d10", danger: "#ff9ca2", dangerTint: "#3b1d22",
};
export const faceInk = "#10262b";
export const faces = ["#f2c09f", "#f0d47c", "#c5dc9a", "#9fdcc4", "#9fd3e8", "#b9c6f5", "#dcbcf0", "#f3b5c6"];
export const useColours = () => (useColorScheme() === "dark" ? dark : light);
export const font = "Atkinson";
/** The edge of a page on a phone. */
export const EDGE = 18;
