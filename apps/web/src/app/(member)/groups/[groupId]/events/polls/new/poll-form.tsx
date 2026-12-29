"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { useIsReady } from "@/components/button";
import { ErrorNotice } from "@/components/error-notice";
import { Icon } from "@/components/icon";
import { Button, Field } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { type Schemas, unwrap, withKey } from "@/lib/api/client";
import { checkPoll, MOST_OPTIONS, OPTION_LENGTH, QUESTION_LENGTH } from "@/lib/polls";

export function PollForm({ groupId }: { groupId: string }) {
  const router = useRouter();
  const isReady = useIsReady();
  const [options, setOptions] = useState(["", ""]);
  const [errors, setErrors] = useState<{ question?: string; options?: string }>({});
  const [isSaved, setSaved] = useState(false);
  const { run, pending, error } = useAction((api, body: Schemas["CreatePollBody"], key) => unwrap(
    api.POST("/v1/groups/{groupId}/polls", { params: { path: { groupId }, header: withKey(key) }, body }),
  ));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { elements } = event.currentTarget;
    const field = (name: string) => elements.namedItem(name) as HTMLInputElement;
    const found = checkPoll(field("question").value, options);
    setErrors(found);
    if (found.question) return field("question").focus();
    if (found.options) return field(`option-${Math.max(0, options.findIndex((text) => !text.trim()))}`).focus();
    void run(found.body, () => {
      setSaved(true); // Stays disabled while the next page loads.
      router.push(`/groups/${encodeURIComponent(groupId)}/events/polls`);
    });
  }

  return (
    <form onSubmit={submit} noValidate autoComplete="off" className="max-w-[35rem]">
      <ErrorNotice error={error} />
      <fieldset disabled={!isReady || pending || isSaved}>
        <Field name="question" label="Question" placeholder="Where do we go on Sunday?" maxLength={QUESTION_LENGTH} error={errors.question} />
        {options.map((text, i) => (
          <Field
            key={i} name={`option-${i}`} label={`Option ${i + 1}`} maxLength={OPTION_LENGTH} value={text} error={i === 0 ? errors.options : undefined}
            onChange={(event) => setOptions(options.map((one, at) => (at === i ? event.target.value : one)))}
          />
        ))}
        <div className="flex flex-wrap gap-3">
          <Button type="submit">{pending || isSaved ? "Asking…" : "Ask the group"}</Button>
          {options.length < MOST_OPTIONS && <Button variant="secondary" onClick={() => setOptions([...options, ""])}><Icon name="plus" />Add an option</Button>}
        </div>
      </fieldset>
    </form>
  );
}
