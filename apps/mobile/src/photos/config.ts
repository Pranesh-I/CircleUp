import { config } from "@/config";
import { isOrigin } from "./rules";

const configured = (config as typeof config & { storageOrigin?: string }).storageOrigin ?? "";
/** Where photos are sent to and loaded from: exactly this origin. "" if it is not set, or is not an origin. Then there are no photos. */
export const storageOrigin = isOrigin(configured) ? configured : "";
