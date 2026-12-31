"use client";

import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef } from "react";
import { useIsReady } from "./button";
import { Icon, type IconName } from "./icon";
import Link from "./link";

export type PopItem = { label: string; icon: IconName; isDanger?: boolean } & ({ href: string } | { onSelect: () => void });

/** Small things to choose from, in a row above the actions. */
export interface PopChoice { text: string; name: string; isChosen: boolean; onSelect: () => void }

const GAP_PX = 6;
const MOVED_PX = 8;

/** A few actions behind one button. The list grows out of that button, to the side with more room. */
export function PopMenu({ label, items, choices = [], className, children }: { label: string; items: PopItem[]; choices?: PopChoice[]; className: string; children: ReactNode }) {
  const isReady = useIsReady();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const openedAt = useRef(0);
  // A list that stays while its button scrolls away belongs to nothing.
  useEffect(() => {
    const isOpen = () => list.current?.matches(":popover-open") ?? false;
    const hide = () => { if (isOpen()) list.current!.hidePopover(); };
    // The last event of an earlier scroll can come after the list has opened, and something else may scroll.
    const onScroll = () => { if (isOpen() && Math.abs(button.current!.getBoundingClientRect().top - openedAt.current) > MOVED_PX) hide(); };
    addEventListener("scroll", onScroll, true);
    addEventListener("resize", hide);
    return () => {
      removeEventListener("scroll", onScroll, true);
      removeEventListener("resize", hide);
    };
  }, []);

  function open() {
    const [from, box] = [button.current!.getBoundingClientRect(), list.current!];
    openedAt.current = from.top;
    box.showPopover();
    const [width, height] = [box.offsetWidth, box.offsetHeight];
    const isAbove = from.bottom + GAP_PX + height > innerHeight && from.top > innerHeight - from.bottom;
    const isRight = from.left + width > innerWidth - 8;
    box.style.top = `${isAbove ? from.top - GAP_PX - height : from.bottom + GAP_PX}px`;
    box.style.left = `${Math.max(8, isRight ? from.right - width : from.left)}px`;
    box.style.transformOrigin = `${isRight ? "right" : "left"} ${isAbove ? "bottom" : "top"}`;
    box.querySelector<HTMLElement>("[role^=menuitem]")?.focus({ preventScroll: true });
  }

  function onKeyDown(event: KeyboardEvent) {
    const all = [...list.current!.querySelectorAll<HTMLElement>("[role^=menuitem]")];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1 + all.length, ArrowLeft: at - 1 + all.length, Home: 0, End: all.length - 1 }[event.key];
    if (event.key === "Tab") list.current!.hidePopover();
    if (to === undefined) return;
    event.preventDefault();
    all[to % all.length]?.focus();
  }

  return (
    <>
      <button ref={button} type="button" disabled={!isReady} aria-label={label} aria-haspopup="menu" aria-controls={id} className={className} onClick={open}>{children}</button>
      <div ref={list} id={id} popover="auto" role="menu" aria-label={label} className="pop-menu" onKeyDown={onKeyDown}>
        {choices.length > 0 && (
          <div role="group" aria-label="Reactions" className="pop-choices">
            {choices.map(({ text, name, isChosen, onSelect }) => (
              <button key={name} type="button" role="menuitemradio" aria-checked={isChosen} aria-label={name} tabIndex={-1} disabled={!isReady} onClick={() => { list.current!.hidePopover(); onSelect(); }}>{text}</button>
            ))}
          </div>
        )}
        {items.map((item) => {
          const content = <><Icon name={item.icon} />{item.label}</>;
          const common = { role: "menuitem", tabIndex: -1, className: item.isDanger ? "is-danger" : undefined };
          return "href" in item
            ? <Link key={item.label} href={item.href} {...common} onClick={() => list.current!.hidePopover()}>{content}</Link>
            // Closed first, so that the focus is back at the button before a dialog opens.
            : <button key={item.label} type="button" disabled={!isReady} {...common} onClick={() => { list.current!.hidePopover(); item.onSelect(); }}>{content}</button>;
        })}
      </div>
    </>
  );
}
