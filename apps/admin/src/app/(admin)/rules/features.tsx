"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { Icon } from "@/components/icon";
import { Notice } from "@/components/ui";
import { ApiError } from "@/lib/api/errors";
import { applyEdits, FEATURES, isOnHere, type RuleSet, rulesHref, type Scope } from "@/lib/rules";
import { publish } from "./publish";

/** Each feature with its own button, so that switching one off takes one look, one reason and two presses. */
export function Features({ scope, name, active, author, inForce, wider, mayEdit }: {
  scope: Scope; name: string; active?: { revision: string; rules: RuleSet }; author: string; inForce: RuleSet; wider?: RuleSet; mayEdit: boolean;
}) {
  const router = useRouter();
  const [refusedAt, setRefusedAt] = useState<string>();
  const own = active?.rules ?? {};
  const revision = active?.revision ?? "0";
  return (
    <>
      {refusedAt !== undefined && refusedAt !== revision && (
        <Notice tone="warn">These rules changed in between, so your change was not made. {author} published version {revision}, which you see now. Look at it, then try again if it is still needed.</Notice>
      )}
      <ul className="grid gap-x-8 lg:grid-cols-2">
        {FEATURES.map((feature) => {
          const isOn = inForce[feature.key] !== false;
          const isOnInWider = wider ? wider[feature.key] !== false : undefined;
          // Off, and not by these rules: switching it on here would do nothing.
          const isOffElsewhere = scope.kind !== "GLOBAL" && !isOn && (isOnHere(own, feature.key) || isOnInWider === false);
          const lower = feature.label.toLowerCase();
          return (
            <li key={feature.key} className="flex min-h-16 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-2">
              <Icon name={feature.icon} />
              <div className="min-w-0 flex-1 basis-48">
                <span className="font-medium">{feature.label}</span>
                {isOffElsewhere && <span className="block text-sm text-muted">Switched off in the wider rules, so it cannot be switched on here.</span>}
              </div>
              <span className={`rounded-sm px-2.5 py-0.5 text-sm font-medium ${isOn ? "bg-good-tint text-good" : "bg-danger-tint text-danger"}`}>{isOn ? "On" : "Off"}</span>
              {mayEdit && !isOffElsewhere && (
                <ConfirmAction
                  label={isOn ? "Switch off" : "Switch on"} accessibleLabel={`Switch ${lower} ${isOn ? "off" : "on"}`} variant={isOn ? "danger" : "secondary"} version={revision}
                  title={`Switch ${lower} ${isOn ? "off" : "on"} for ${name}?`} reason="Reason"
                  confirm={isOn ? "Switch off now" : "Switch on now"} confirming={isOn ? "Switching off" : "Switching on"}
                  perform={(api, key, reason) => publish(api, key, { scope, rules: applyEdits(scope.kind, own, { [feature.key]: !isOn }).rules, expectedRevision: revision, reason })
                    .then((published) => { router.push(rulesHref(scope, "", { published })); })}
                  onDone={() => setRefusedAt(undefined)}
                  onFailure={(error) => {
                    const isStale = error instanceof ApiError && error.reason === "STALE_VERSION";
                    if (isStale) setRefusedAt(revision);
                    return isStale;
                  }}
                >
                  <p>{isOn ? feature.off : feature.on}</p>
                  <p>This counts at once.{!isOn && scope.kind === "GLOBAL" && " It stays off where a region or an organization has switched it off."}</p>
                </ConfirmAction>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
