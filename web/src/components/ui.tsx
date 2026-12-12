import type { ReactNode } from "react";
import { SEV_COLOR } from "../lib/format";

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="var(--color-deck-2)" stroke="var(--color-rule)" />
      <path d="M7 17.5 25 8l-5.5 17-4.2-6.1L7 17.5Z" fill="var(--color-signal)" />
      <path d="m15.3 18.9 4.2 6.1L25 8 15.3 18.9Z" fill="var(--color-signal-deep)" />
    </svg>
  );
}

export function Severity({ s }: { s: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11.5px] font-medium capitalize" style={{ color: SEV_COLOR[s], borderColor: `color-mix(in oklab, ${SEV_COLOR[s]} 40%, transparent)`, background: `color-mix(in oklab, ${SEV_COLOR[s]} 10%, transparent)` }}>
      <span className="size-1.5 rounded-full" style={{ background: SEV_COLOR[s] }} />
      {s}
    </span>
  );
}

export function Chip({ children, tone = "mist" }: { children: ReactNode; tone?: "mist" | "add" | "del" | "signal" | "sky" }) {
  const c = `var(--color-${tone})`;
  return (
    <span className="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[12px]" style={{ color: c, borderColor: `color-mix(in oklab, ${c} 35%, transparent)`, background: `color-mix(in oklab, ${c} 8%, transparent)` }}>
      {children}
    </span>
  );
}

export function Button({ href, onClick, children, kind = "primary", external }: { href?: string; onClick?: () => void; children: ReactNode; kind?: "primary" | "ghost"; external?: boolean }) {
  const cls =
    kind === "primary"
      ? "bg-signal text-ink hover:bg-[#ffc766] font-semibold"
      : "border border-rule text-paper hover:border-mist/60 hover:bg-deck";
  const base = `inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-[14.5px] transition-colors ${cls}`;
  if (href) return <a className={base} href={href} {...(external ? { target: "_blank", rel: "noreferrer" } : {})}>{children}</a>;
  return <button type="button" className={base} onClick={onClick}>{children}</button>;
}

export function Section({ id, title, lead, children, className = "" }: { id?: string; title: string; lead?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={`mx-auto max-w-6xl scroll-mt-24 px-5 py-20 sm:px-8 ${className}`}>
      <h2 className="display max-w-3xl text-[34px] sm:text-[44px]">{title}</h2>
      {lead && <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-mist">{lead}</p>}
      <div className="mt-10">{children}</div>
    </section>
  );
}

export function GitHubIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

export function Spinner() {
  return <span className="inline-block size-4 animate-spin rounded-full border-2 border-mist/30 border-t-signal" aria-label="Loading" />;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-rule px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-2 text-[14px] text-mist">{children}</div>}
    </div>
  );
}

/** Title band for inner pages, with the same aurora as the home hero. */
export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="relative overflow-hidden border-b border-rule/50">
      <div className="aurora opacity-70" aria-hidden="true"><span /><span /><span /></div>
      <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="relative mx-auto max-w-6xl px-5 pb-12 pt-16 sm:px-8">
        <h1 className="display text-[44px] sm:text-[64px]">{title}</h1>
        {children && <div className="mt-5 max-w-2xl text-[17px] leading-relaxed text-mist">{children}</div>}
      </div>
    </div>
  );
}
