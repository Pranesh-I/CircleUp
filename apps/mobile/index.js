// Before anything else: LiveKit needs the phone's WebRTC in place of the browser's.
import { registerGlobals } from "@livekit/react-native";
import "expo-router/entry";
import "@/calls/decline";
import "@/location";

registerGlobals();
