import type { Schemas } from "@/lib/api/client";

/** What the last lists said, so that a group opens at once with its name and colour. In memory only. */
const known = new Map<string, Schemas["Group"]>();
export const rememberGroups = (groups: Schemas["Group"][]) => groups.forEach((group) => known.set(group.groupId, group));
export const knownGroup = (groupId: string) => known.get(groupId);
export const forgetGroups = () => known.clear();
