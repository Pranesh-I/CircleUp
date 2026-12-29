"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChangeList } from "@/components/change-list";
import { ConfirmAction } from "@/components/confirm-action";
import { Switch } from "@/components/switch";
import { Badge, ButtonLink, Card, Field, Notice } from "@/components/ui";
import { ApiError } from "@/lib/api/errors";
import { applyEdits, describeNumber, differences, type Edits, effectsOf, FEATURES, HOW_TO_ENTER, isOnHere, NUMBERS, numberText, PARTS, type RuleSet, rulesHref, type Scope, widerRules } from "@/lib/rules";
import { publish } from "../publish";

interface Active { revision: string; rules: RuleSet; author: string; time: string; reason: string }

const Changed = ({ before }: { before: string }) => <p><Badge>Changed</Badge> <span className="text-sm">Was: {before}</span></p>;

/** All rules of one scope. Nothing counts before it is published. */
export function RuleEditor({ scope, name, active, inForce, wider }: { scope: Scope; name: string; active: Active; inForce: RuleSet; wider?: RuleSet }) {
  const router = useRouter();
  const [edits, setEdits] = useState<Edits>({});
  // The version that this person started from. If the page brings a newer one, somebody published in between.
  const [known] = useState(active);
  const [isChecked, setIsChecked] = useState(false);
  const conflict = useRef<HTMLDivElement>(null);
  const isOutdated = known.revision !== active.revision;
  useEffect(() => { if (isOutdated) conflict.current?.focus(); }, [isOutdated, active.revision]);

  const { kind } = scope;
  const { rules, changes, errors } = applyEdits(kind, active.rules, edits, wider);
  const changeOf = new Map(changes.map((change) => [change.key, change]));
  const theirs = isOutdated ? differences(kind, known.rules, active.rules) : [];
  const edit = (change: Edits) => { setEdits((now) => ({ ...now, ...change })); setIsChecked(false); };

  function check(): boolean {
    setIsChecked(true);
    const wrong = NUMBERS.find((rule) => errors[rule.key]);
    if (wrong) document.getElementById(wrong.key)?.focus();
    return !wrong && changes.length > 0;
  }

  return (
    <>
      {isOutdated && (
        <div ref={conflict} tabIndex={-1} className="mb-6">
          <Notice tone="warn">
            <p className="font-medium">{active.author} published version {active.revision} in between, on {active.time}. Reason: {active.reason}</p>
            {theirs.length > 0 ? <><p>It changed:</p><ChangeList changes={theirs} /></> : <p>It has the same values as before.</p>}
            <p>{changes.length > 0 ? "Your entries are still here and not published. Check them against the new version, then publish." : "You have no other changes than these."}</p>
          </Notice>
        </div>
      )}
      <div>
        <Card title="Features">
          <div className="grid gap-x-8 md:grid-cols-2 lg:grid-cols-3">{FEATURES.map((feature) => {
            const isOn = edits[feature.key] ?? isOnHere(active.rules, feature.key);
            const change = changeOf.get(feature.key);
            const isOffElsewhere = kind !== "GLOBAL" && (wider ? wider[feature.key] === false : inForce[feature.key] === false && isOnHere(active.rules, feature.key));
            return (
              <Switch key={feature.key} id={feature.key} icon={feature.icon} label={feature.label} checked={isOn} onChange={(on) => edit({ [feature.key]: on })}>
                {(change || isOffElsewhere) && (
                  <>
                    {change && <Changed before={change.before} />}
                    {isOffElsewhere && <p className="text-sm text-muted">Switched off in the wider rules. It stays off, whatever is set here.</p>}
                  </>
                )}
              </Switch>
            );
          })}</div>
        </Card>
        <div className="grid gap-x-5 lg:grid-cols-2">{PARTS.map(({ part, title }) => (
          <Card key={part} title={title}>
            <div className="grid items-end gap-x-4 sm:grid-cols-2">{NUMBERS.filter((rule) => rule.part === part).map((rule) => {
              const change = changeOf.get(rule.key);
              const limit = widerRules(rule.key, active.rules, inForce, wider);
              return (
                <Field
                  key={rule.key} name={rule.key} label={rule.label} inputMode={rule.unit === "MB" || rule.unit === "GB" ? "decimal" : rule.unit === "minutes" ? "text" : "numeric"} autoComplete="off" value={edits[rule.key] ?? numberText(active.rules, rule)}
                  onChange={(event) => edit({ [rule.key]: event.target.value })}
                  hint={[HOW_TO_ENTER[rule.unit], rule.mayBeOpen && kind === "GLOBAL" && "Empty means no limit.", kind !== "GLOBAL" && limit && `Wider limit: ${describeNumber(rule, limit)}.`].filter(Boolean).join(" ") || undefined}
                  error={isChecked || edits[rule.key] !== undefined ? errors[rule.key] : undefined}
                  note={change && <Changed before={change.before} />}
                />
              );
            })}</div>
          </Card>
        ))}</div>
        {isChecked && Object.keys(errors).length === 0 && changes.length === 0 && <Notice>Nothing is different from version {active.revision}, so there is nothing to publish.</Notice>}
        {isChecked && Object.keys(errors).length > 0 && <Notice tone="danger">Nothing was published. Correct the marked values first.</Notice>}
        <div className="flex flex-wrap gap-3">
          <ConfirmAction
            label="Check and publish" variant="primary" version={active.revision} canOpen={check}
            title={`Publish these rules for ${name}?`} reason="Reason" confirm="Publish now" confirming="Publishing" dismiss="Go on editing"
            perform={(api, key, reason) => publish(api, key, { scope, rules, expectedRevision: active.revision, reason }).then((published) => { router.push(rulesHref(scope, "", { published })); })}
            onDone={() => undefined}
            onFailure={(error) => error instanceof ApiError && error.reason === "STALE_VERSION"}
          >
            <ChangeList changes={changes} />
            {effectsOf(changes, active.rules, rules).map((effect) => <p key={effect}>{effect}</p>)}
            <p>This counts at once.</p>
          </ConfirmAction>
          <ButtonLink href={rulesHref(scope)} variant="secondary">Do not change anything</ButtonLink>
        </div>
      </div>
    </>
  );
}
