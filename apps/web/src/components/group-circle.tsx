import { type Colour } from "@/lib/colours";
import { initialsOf } from "@/lib/face";
import { GroupPicture, type PictureRef } from "./group-picture";

/** A group in its colour. Its name always stands next to it. */
export function GroupCircle({ name, colour, picture }: { name: string; colour: Colour; picture?: PictureRef }) {
  return <span aria-hidden="true" className={`group-circle colour-${colour}`}>{initialsOf(name) || "?"}<GroupPicture picture={picture} /></span>;
}

/** Decoration: the photo that the owner chose, or rings in the group's colour. */
const RINGS: [x: number, y: number, radius: number, isDark?: boolean][] = [[60, 70, 90], [190, 10, 60, true], [330, 80, 74, true], [470, 20, 50], [620, 86, 96], [760, 6, 64, true], [900, 70, 80, true], [1010, 20, 60]];
export function GroupBanner({ picture }: { picture?: PictureRef }) {
  return (
    <div className="group-banner"><svg aria-hidden="true" viewBox="0 0 1080 100" preserveAspectRatio="xMidYMid slice">
      {RINGS.map(([x, y, radius, isDark]) => (
        <g key={x}><circle cx={x} cy={y} r={radius} className={isDark ? "ring-dark" : "ring-light"} /><circle cx={x} cy={y} r={radius * 0.55} className="ring-hole" /></g>
      ))}
    </svg><GroupPicture picture={picture} /></div>
  );
}
