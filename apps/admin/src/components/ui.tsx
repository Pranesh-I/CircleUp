import { Button, type Variant } from "./button";
import { Icon, type IconName } from "./icon";
import Link from "./link";
import { VARIANTS } from "./variants";
import type { ComponentProps, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

export { Button, type Variant };

export function ButtonLink({ variant = "primary", ...props }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={VARIANTS[variant]} {...props} />;
}

/** A full page load. Use it for /auth routes, which must never be prefetched. */
export function HardLink({ variant = "primary", ...props }: ComponentProps<"a"> & { variant?: Variant }) {
  return <a className={VARIANTS[variant]} {...props} />;
}

/** Above the heading: the way to the page that this one belongs to. */
export function BackLink({ children, ...props }: ComponentProps<typeof Link>) {
  return <p className="-mt-2 mb-2"><Link className="inline-flex min-h-11 items-center gap-1 text-accent hover:underline" {...props}><Icon name="back" /><span className="min-w-0 break-words">{children}</span></Link></p>;
}

export function PageHeader({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[1.75rem] leading-8 font-extrabold break-words lg:text-2xl">{title}</h1>
        {children && <div className="mt-1 max-w-prose break-words text-muted">{children}</div>}
      </div>
      {action}
    </div>
  );
}

/** One part of a page. */
export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="card mb-5 rounded-lg border border-line bg-surface p-4 lg:p-5">
      {title && <h2 className="mb-3 text-lg font-bold">{title}</h2>}
      {children}
    </section>
  );
}

const NOTICE = { info: "bg-tint text-ink", warn: "bg-warn-tint text-warn", danger: "bg-danger-tint text-danger" };

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "danger"; children: ReactNode }) {
  return (
    <div role={tone === "info" ? "status" : "alert"} className={`mb-4 rounded-md px-4 py-3 ${NOTICE[tone]}`}>
      {children}
    </div>
  );
}

/** A list with nothing in it. The words say why. */
export function Empty({ icon, children }: { icon: IconName; children: ReactNode }) {
  return <div className="empty"><span><Icon name={icon} /></span><p>{children}</p></div>;
}

/** Without a value: something is going on, for an unknown time. Needs a label. */
export function ProgressBar(props: ComponentProps<"progress">) {
  return (
    <progress
      className="block h-2 w-full appearance-none overflow-hidden rounded-full border-0 bg-tint [&::-moz-progress-bar]:bg-accent [&::-webkit-progress-bar]:bg-tint [&::-webkit-progress-value]:bg-accent"
      {...props}
    />
  );
}

export function Badge({ children }: { children: ReactNode }) {
  return <span className="inline-block rounded-sm bg-tint px-2.5 py-0.5 text-sm font-medium whitespace-nowrap text-ink">{children}</span>;
}

type FieldProps = ComponentProps<"input"> & { name: string; label: string; hint?: string; error?: string; note?: ReactNode };

export function Field({ label, hint, error, note, name, id = name, ...props }: FieldProps) {
  const described = [hint && `${id}-hint`, error && `${id}-error`, note && `${id}-note`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="mb-4">
      <label htmlFor={id} className="mb-1 block font-medium">{label}</label>
      {hint && <p id={`${id}-hint`} className="mb-1 text-sm text-muted">{hint}</p>}
      <input
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={described}
        className="min-h-11 w-full rounded-md border border-field bg-surface px-3 py-2 aria-invalid:border-2 aria-invalid:border-danger"
        {...props}
      />
      {error && <p id={`${id}-error`} className="mt-1 text-sm text-danger">{error}</p>}
      {note && <div id={`${id}-note`} className="mt-1">{note}</div>}
    </div>
  );
}

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & { name: string; label: string; hint?: string };

export function SelectField({ label, hint, name, id = name, ...props }: SelectProps) {
  return (
    <div className="mb-4">
      <label htmlFor={id} className="mb-1 block font-medium">{label}</label>
      {hint && <p id={`${id}-hint`} className="mb-1 text-sm text-muted">{hint}</p>}
      <select id={id} name={name} aria-describedby={hint && `${id}-hint`} className="min-h-11 w-full rounded-md border border-field bg-surface px-3 py-2" {...props} />
    </div>
  );
}

type TextAreaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { name: string; label: string };

export function TextAreaField({ label, name, id = name, ...props }: TextAreaProps) {
  return (
    <div className="mb-4">
      <label htmlFor={id} className="mb-1 block font-medium">{label}</label>
      <textarea id={id} name={name} className="w-full rounded-md border border-field bg-surface px-3 py-2" {...props} />
    </div>
  );
}

/** Lists are paged with the API's opaque token, which only leads forward. */
export function Pagination({ path, query, current, next }: { path: string; query?: Record<string, string>; current?: string; next: string }) {
  if (!current && !next) return null;
  return (
    <nav aria-label="Pages" className="mt-4 flex gap-3">
      {current && <ButtonLink href={query ? `${path}?${new URLSearchParams(query)}` : path} variant="secondary">First page</ButtonLink>}
      {next && <ButtonLink href={`${path}?${new URLSearchParams({ ...query, page: next })}`} variant="secondary">Next page</ButtonLink>}
    </nav>
  );
}
