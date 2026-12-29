/** A circle and a tick that draw themselves. Decoration: the words next to it say what worked. */
export function CheckMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="check-mark" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" pathLength="1" /><path d="M7.500 12.500l3 3 6-6.500" pathLength="1" />
    </svg>
  );
}
