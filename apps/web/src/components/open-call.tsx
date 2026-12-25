import { type Schemas } from "@/lib/api/client";
import { kindOf, listNames, withStatus } from "@/lib/calls";
import { DeclineCall } from "./decline-call";
import { Icon } from "./icon";
import { HardLink } from "./ui";

/** A call that goes on now, with the way in. A full page load, because only the call's own page may use the microphone and the camera. */
export function OpenCall({ call, me, names }: { call: Schemas["Call"]; me: string; names?: Map<string, string> }) {
  const nameOf = (id: string) => (id === me ? "you" : names?.get(id) || "an unknown member");
  const inside = withStatus(call, "JOINED");
  const rings = withStatus(call, "RINGING").includes(me);
  return (
    <section aria-label="Call" className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-md bg-tint px-4 py-3">
      <span className="text-accent"><Icon name={call.kind === "CALL_KIND_VIDEO" ? "video" : "call"} /></span>
      <div className="min-w-0 flex-1 basis-52">
        <p className="font-bold">{rings && !call.eventId ? `${names?.get(call.initiatorAccountId) || "An unknown member"} is calling` : `${kindOf(call)} now`}</p>
        <p className="break-words">{inside.length ? `In the call: ${listNames(inside.map(nameOf))}` : call.eventId ? "It was started by an event. Nobody is in it yet." : `${rings ? `${kindOf(call)}.` : `Started by ${nameOf(call.initiatorAccountId)}.`} Nobody is in it yet.`}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <HardLink href={`/groups/${call.groupId}/calls/${call.callId}`}>Open call</HardLink>
        {rings && <DeclineCall call={call} />}
      </div>
    </section>
  );
}
