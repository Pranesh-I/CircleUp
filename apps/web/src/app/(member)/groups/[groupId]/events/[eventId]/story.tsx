"use client";

import { Icon } from "@/components/icon";
import { toast } from "@/components/toasts";
import { Button } from "@/components/ui";
import type { Story } from "@/lib/circle-day";

/** What is left of the day, in one card. Nothing leaves CircleUp unless somebody shares it. */
export function StoryCard({ title, date, story }: { title: string; date: string; story: Story }) {
  async function share() {
    try {
      if (navigator.share) return await navigator.share({ text: story.text });
      await navigator.clipboard.writeText(story.text);
      toast("The story was copied. Paste it wherever you like.");
    } catch (error) {
      if ((error as Error).name !== "AbortError") toast("The story could not be shared.");
    }
  }
  return (
    <section aria-label="The story of the day" className="story">
      <p className="story-day">Circle Day, {date}</p>
      <h2>{title}</h2>
      <dl>{story.facts.map(({ value, label }) => <div key={label}><dd>{value}</dd><dt>{label}</dt></div>)}</dl>
      {story.first && <p className="story-first">{story.first}</p>}
      <Button variant="secondary" onClick={() => void share()}><Icon name="send" />Share the story</Button>
    </section>
  );
}
