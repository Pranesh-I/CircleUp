import type { IconName } from "@/components/icon";

type GroupPage = [address: string, name: string, icon: IconName];
const PAGES: GroupPage[] = [["photos", "Photos", "photo"], ["expenses", "Expenses", "money"], ["events", "Events", "event"], ["location", "Map", "map"]];

/** Calls only where LiveKit is configured. */
export const groupPages = (hasCalls: boolean): GroupPage[] => (hasCalls ? [...PAGES, ["calls", "Calls", "call"]] : PAGES);
