import type { Schemas } from "@/lib/api/client";
import { colourOf, type ColourName } from "@/ui/colours";

export interface SettingsDraft { name: string; description: string; colour: ColourName }
export const draftOf = (group: Schemas["Group"]): SettingsDraft => ({ name: group.name, description: group.description, colour: colourOf(group) });

/** Only what is different from `before`, what the form started with. So nothing else is overwritten, and a colour that nobody chose is not fixed. */
export function changeOf(draft: SettingsDraft, before: SettingsDraft): Pick<Schemas["UpdateGroupBody"], "name" | "description" | "colour"> {
  const [name, description] = [draft.name.trim(), draft.description.trim()];
  return {
    ...(name !== before.name && { name }),
    ...(description !== before.description && { description }),
    ...(draft.colour !== before.colour && { colour: `GROUP_COLOUR_${draft.colour.toUpperCase()}` as Schemas["GroupColour"] }),
  };
}
