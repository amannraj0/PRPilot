import { AnimatePresence, motion } from "motion/react";
import type { ReactNode } from "react";
import { Link, useRouter } from "../lib/router";
import { ScrollProgress } from "./fx";
import { GitHubIcon, Logo } from "./ui";

export const REPO_URL = "https://github.com/amannraj0/PRPilot";

const NAV = [
  { to: "/#how", label: "How it works" },
  { to: "/benchmark", label: "Benchmark" },
  { to: "/reviews", label: "Reviews" },
  { to: "/setup", label: "Install" },
];

export function Shell({ children }: { children: ReactNode }) {
  const { path } = useRouter();
  const active = (to: string) => (to.startsWith("/#") ? false : path === to || (to !== "/" && path.startsWith(to)));
  return (
    <div className="grain min-h-screen">
      <ScrollProgress />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-signal focus:px-3 focus:py-2 focus:text-ink">Skip to content</a>
      <header className="sticky top-0 z-40 border-b border-rule/60 bg-ink/70 backdrop-blur-xl backdrop-saturate-150">
        <nav className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-5 sm:px-8" aria-label="Main">
          <Link to="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <Logo />
            <span className="text-[16px]">PR Pilot</span>
          </Link>
          <div className="ml-auto hidden items-center gap-1 md:flex">
            {NAV.map((n) => (
              <Link key={n.to} to={n.to} className={`relative rounded-md px-3 py-1.5 text-[14px] transition-colors ${active(n.to) ? "text-paper" : "text-mist hover:text-paper"}`}>
                {active(n.to) && <motion.span layoutId="nav-pill" className="absolute inset-0 -z-10 rounded-md bg-deck-2" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                {n.label}
              </Link>
            ))}
          </div>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-2 rounded-md border border-rule px-3 py-1.5 text-[13.5px] text-mist transition-colors hover:text-paper md:ml-2">
            <GitHubIcon /> <span className="hidden sm:inline">Source</span>
          </a>
        </nav>
        <div className="flex gap-1 overflow-x-auto border-t border-rule/50 px-3 py-1.5 [scrollbar-width:none] md:hidden">
          {NAV.map((n) => (
            <Link key={n.to} to={n.to} className={`shrink-0 rounded-md px-3 py-1 text-[13.5px] ${active(n.to) ? "bg-deck-2 text-paper" : "text-mist"}`}>{n.label}</Link>
          ))}
        </div>
      </header>
      <AnimatePresence mode="wait">
        <motion.main id="main" key={path} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.22, ease: "easeOut" }}>
          {children}
        </motion.main>
      </AnimatePresence>
      <footer className="mt-24 border-t border-rule/70">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-10 text-[13.5px] text-mist sm:flex-row sm:items-center sm:px-8">
          <div className="flex items-center gap-2.5"><Logo size={20} /> PR Pilot, an open-source project by Aman Raj</div>
          <div className="flex gap-5 sm:ml-auto">
            <a className="hover:text-paper" href={REPO_URL} target="_blank" rel="noreferrer">GitHub</a>
            <a className="hover:text-paper" href={`${REPO_URL}/blob/main/eval/results/REPORT.md`} target="_blank" rel="noreferrer">Eval report</a>
            <a className="hover:text-paper" href={`${REPO_URL}/blob/main/docs/ARCHITECTURE.md`} target="_blank" rel="noreferrer">Architecture</a>
            <span>MIT licence</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
