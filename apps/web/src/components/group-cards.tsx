"use client";

import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Colour } from "@/lib/colours";
import { inOrder, orderText, saveOrder } from "@/lib/look";
import { EASE, isCalm } from "@/lib/motion";
import { useIsReady } from "./button";
import { GroupBanner, GroupCircle } from "./group-circle";
import type { PictureRef } from "./group-picture";
import { Icon } from "./icon";
import Link from "./link";
import { Badge } from "./ui";
import { Unread } from "./unread";

export interface GroupCard { groupId: string; name: string; description: string; colour: Colour; members: string; /** Only when it is not a usual one. */ status?: string; picture?: PictureRef; banner?: PictureRef; unread?: number }

/** Close to the edge of the window, the page follows. */
const EDGE_PX = 90;

/** All groups as cards. They can be lifted by their handle and put in another order, which Home follows too. */
export function GroupCards({ groups, canMove }: { groups: GroupCard[]; canMove: boolean }) {
  const isReady = useIsReady();
  const list = useRef<HTMLUListElement>(null);
  const drag = useRef<{ from: number; to: number; startY: number; card: HTMLElement; cards: HTMLElement[]; places: { top: number; height: number }[] }>(undefined);
  const [order, setOrder] = useState<string>();
  const [said, setSaid] = useState("");
  const shown = order === undefined ? groups : inOrder(groups, order);

  /** Every card glides from where it is seen now to its new place. */
  function move(from: number, to: number) {
    const cards = [...list.current!.children] as HTMLElement[];
    const before = new Map(cards.map((card) => [card, card.getBoundingClientRect().top]));
    // Without their own transitions, or they would be measured on the way.
    list.current!.classList.add("is-settling");
    for (const card of cards) card.style.transform = "";
    if (from !== to) {
      const ids = shown.map(({ groupId }) => groupId);
      ids.splice(to, 0, ...ids.splice(from, 1));
      flushSync(() => {
        setOrder(orderText(ids));
        setSaid(`${shown[from]!.name} is now number ${to + 1} of ${ids.length}.`);
      });
      saveOrder(ids);
    }
    for (const [card, top] of before) {
      const by = top - card.getBoundingClientRect().top;
      if (by && !isCalm()) card.animate({ transform: [`translateY(${by}px)`, "none"] }, { duration: 320, easing: EASE });
    }
    list.current!.classList.remove("is-settling");
  }

  function lift(event: PointerEvent<HTMLButtonElement>, from: number) {
    if (event.button !== 0) return;
    const cards = [...list.current!.children] as HTMLElement[];
    const card = cards[from]!;
    event.currentTarget.setPointerCapture(event.pointerId);
    card.classList.add("is-lifted");
    drag.current = { from, to: from, startY: event.pageY, card, cards, places: cards.map((one) => ({ top: one.offsetTop, height: one.offsetHeight })) };
  }
  function pull(event: PointerEvent) {
    const now = drag.current;
    if (!now) return;
    if (event.clientY < EDGE_PX) scrollBy(0, -14);
    else if (event.clientY > innerHeight - EDGE_PX) scrollBy(0, 14);
    const { from, startY, card, cards, places } = now;
    const by = event.pageY - startY;
    const own = places[from]!;
    const middle = own.top + own.height / 2 + by;
    // How many of the others have their middle above it.
    now.to = places.filter(({ top, height }, i) => i !== from && top + height / 2 < middle).length;
    card.style.transform = `translateY(${by}px) scale(1.02)`;
    const room = (places[1]!.top - places[0]!.top - places[0]!.height) + own.height;
    cards.forEach((one, i) => {
      if (i !== from) one.style.transform = i > from && i <= now.to ? `translateY(${-room}px)` : i < from && i >= now.to ? `translateY(${room}px)` : "";
    });
  }
  function drop(isDone: boolean) {
    const now = drag.current;
    if (!now) return;
    drag.current = undefined;
    now.card.classList.remove("is-lifted");
    move(now.from, isDone ? now.to : now.from);
  }
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, from: number) {
    const to = event.key === "ArrowUp" ? from - 1 : event.key === "ArrowDown" ? from + 1 : from;
    if (to === from) return;
    event.preventDefault();
    if (to < 0 || to >= shown.length) return;
    const handle = event.currentTarget;
    move(from, to);
    handle.focus(); // The browser forgets it when an element moves.
  }

  return (
    <>
      {canMove && <p id="move-hint" className="mb-3 text-sm text-muted">Pull a group by its handle to change the order, or use the arrow keys on it. Home follows. Only this browser remembers it.</p>}
      <p role="status" className="sr-only">{said}</p>
      {/* Otherwise the browser sometimes drags the link of the card instead, and ends ours. */}
      <ul ref={list} className="relative grid gap-5" onDragStart={(event) => event.preventDefault()}>
        {shown.map(({ groupId, name, description, colour, members, status, picture, banner, unread }, i) => (
          <li key={groupId} className={`group-card colour-${colour}`}>
            <GroupBanner picture={banner} />
            <GroupCircle name={name} colour={colour} picture={picture} />
            <div className="group-card-text">
              {/* The link covers the whole card. */}
              <h2><Link href={`/groups/${groupId}/chat`} className="after:absolute after:inset-0">{name}<Unread count={unread} /></Link></h2>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">{status && <Badge>{status}</Badge>}{members}</p>
              {description && <p className="line-clamp-2 basis-full break-words">{description}</p>}
            </div>
            {canMove && (
              <button
                type="button" disabled={!isReady} aria-label={`Move ${name}`} aria-describedby="move-hint" className="group-handle"
                onPointerDown={(event) => lift(event, i)} onPointerMove={pull} onPointerUp={(event) => { pull(event); drop(true); }} onPointerCancel={() => drop(false)} onKeyDown={(event) => onKeyDown(event, i)}
              >
                <Icon name="grip" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
