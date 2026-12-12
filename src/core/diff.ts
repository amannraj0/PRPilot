/**
 * Unified-diff parsing.
 *
 * GitHub only accepts inline review comments on lines that appear inside a
 * diff hunk, so every finding the agent produces is checked against the
 * structures built here before it is posted.
 */

export type DiffLineKind = "add" | "del" | "ctx";

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
  /** Line number in the old file (undefined for added lines). */
  oldLine?: number;
  /** Line number in the new file (undefined for deleted lines). */
  newLine?: number;
}

export interface DiffHunk {
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export type FileStatus = "added" | "deleted" | "modified" | "renamed";

export interface DiffFile {
  oldPath: string;
  newPath: string;
  /** Convenience: the path that exists after the change (newPath unless deleted). */
  path: string;
  status: FileStatus;
  binary: boolean;
  hunks: DiffHunk[];
  additions: number;
  deletions: number;
}

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

function stripPrefix(p: string): string {
  if (p === "/dev/null") return p;
  return p.replace(/^[ab]\//, "");
}

export function parseUnifiedDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = [];
  const lines = diff.replace(/\r\n/g, "\n").split("\n");
  let cur: DiffFile | null = null;
  let hunk: DiffHunk | null = null;
  let oldNo = 0;
  let newNo = 0;
  let remOld = 0;
  let remNew = 0;

  const finish = () => {
    if (cur) {
      cur.path = cur.status === "deleted" ? cur.oldPath : cur.newPath;
      files.push(cur);
    }
    cur = null;
    hunk = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("diff --git ")) {
      finish();
      const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
      cur = {
        oldPath: m ? m[1] : "",
        newPath: m ? m[2] : "",
        path: "",
        status: "modified",
        binary: false,
        hunks: [],
        additions: 0,
        deletions: 0,
      };
      continue;
    }
    if (!cur) {
      // Tolerate diffs without the "diff --git" header (plain `diff -u`).
      if (line.startsWith("--- ") && lines[i + 1]?.startsWith("+++ ")) {
        cur = { oldPath: "", newPath: "", path: "", status: "modified", binary: false, hunks: [], additions: 0, deletions: 0 };
      } else {
        continue;
      }
    }
    if (!hunk && cur.hunks.length > 0 && line.startsWith("--- ") && lines[i + 1]?.startsWith("+++ ")) {
      finish();
      cur = { oldPath: "", newPath: "", path: "", status: "modified", binary: false, hunks: [], additions: 0, deletions: 0 };
    }
    const c: DiffFile = cur!;
    if (!hunk) {
      if (line.startsWith("new file mode")) { c.status = "added"; continue; }
      if (line.startsWith("deleted file mode")) { c.status = "deleted"; continue; }
      if (line.startsWith("rename from ")) { c.oldPath = line.slice(12); c.status = "renamed"; continue; }
      if (line.startsWith("rename to ")) { c.newPath = line.slice(10); c.status = "renamed"; continue; }
      if (line.startsWith("Binary files ") || line.startsWith("GIT binary patch")) { c.binary = true; continue; }
      if (line.startsWith("--- ")) {
        const p = stripPrefix(line.slice(4).split("\t")[0]);
        if (p === "/dev/null") c.status = "added"; else c.oldPath = p;
        continue;
      }
      if (line.startsWith("+++ ")) {
        const p = stripPrefix(line.slice(4).split("\t")[0]);
        if (p === "/dev/null") c.status = "deleted"; else c.newPath = p;
        continue;
      }
    }
    const hm = HUNK_RE.exec(line);
    if (hm) {
      hunk = {
        header: line,
        oldStart: Number(hm[1]),
        oldLines: hm[2] === undefined ? 1 : Number(hm[2]),
        newStart: Number(hm[3]),
        newLines: hm[4] === undefined ? 1 : Number(hm[4]),
        lines: [],
      };
      oldNo = hunk.oldStart;
      newNo = hunk.newStart;
      remOld = hunk.oldLines;
      remNew = hunk.newLines;
      c.hunks.push(hunk);
      continue;
    }
    if (!hunk) continue;
    const h: DiffHunk = hunk;
    if (line.startsWith("+")) {
      h.lines.push({ kind: "add", text: line.slice(1), newLine: newNo++ });
      c.additions++;
      remNew--;
    } else if (line.startsWith("-")) {
      h.lines.push({ kind: "del", text: line.slice(1), oldLine: oldNo++ });
      c.deletions++;
      remOld--;
    } else if (line.startsWith(" ")) {
      h.lines.push({ kind: "ctx", text: line.slice(1), oldLine: oldNo++, newLine: newNo++ });
      remOld--; remNew--;
    } else if (line === "" && i === lines.length - 1) {
      // trailing newline of the whole diff
    } else if (line.startsWith("\\")) {
      // "\ No newline at end of file"
    } else if (line === "") {
      // Some tools emit an empty context line without the leading space.
      h.lines.push({ kind: "ctx", text: "", oldLine: oldNo++, newLine: newNo++ });
      remOld--; remNew--;
    }
    if (remOld <= 0 && remNew <= 0 && !lines[i + 1]?.startsWith("\\")) hunk = null;
  }
  finish();
  return files.filter((f) => f.newPath || f.oldPath);
}

/** New-side line numbers GitHub will accept a RIGHT-side comment on. */
export function commentableLines(file: DiffFile): Set<number> {
  const s = new Set<number>();
  for (const h of file.hunks) for (const l of h.lines) if (l.newLine !== undefined) s.add(l.newLine);
  return s;
}

/** New-side line numbers that were added or changed by the PR. */
export function addedLines(file: DiffFile): Set<number> {
  const s = new Set<number>();
  for (const h of file.hunks) for (const l of h.lines) if (l.kind === "add" && l.newLine !== undefined) s.add(l.newLine);
  return s;
}

/** Nearest commentable line to `line` within `maxDistance`, or undefined. */
export function snapToDiff(file: DiffFile, line: number, maxDistance = 6): number | undefined {
  const ok = commentableLines(file);
  if (ok.has(line)) return line;
  let best: number | undefined;
  let bestD = Infinity;
  const added = addedLines(file);
  for (const n of ok) {
    // Prefer added lines when equidistant: that is where the change is.
    const d = Math.abs(n - line) - (added.has(n) ? 0.1 : 0);
    if (d < bestD) { bestD = d; best = n; }
  }
  return bestD <= maxDistance ? best : undefined;
}

export interface DiffStats {
  files: number;
  additions: number;
  deletions: number;
}

export function diffStats(files: DiffFile[]): DiffStats {
  return {
    files: files.length,
    additions: files.reduce((a, f) => a + f.additions, 0),
    deletions: files.reduce((a, f) => a + f.deletions, 0),
  };
}

/**
 * Render a diff for the model with explicit new-file line numbers, so the
 * model can cite exact lines without counting hunk offsets itself.
 */
export function renderDiffForModel(files: DiffFile[], opts: { maxChars?: number; only?: string } = {}): string {
  const maxChars = opts.maxChars ?? 24_000;
  const out: string[] = [];
  for (const f of files) {
    if (opts.only && f.path !== opts.only) continue;
    out.push(`=== ${f.path} (${f.status}, +${f.additions} -${f.deletions})${f.status === "renamed" ? ` renamed from ${f.oldPath}` : ""}`);
    if (f.binary) { out.push("  [binary file]"); continue; }
    for (const h of f.hunks) {
      out.push(h.header);
      for (const l of h.lines) {
        const no = l.newLine !== undefined ? String(l.newLine).padStart(5) : "     ";
        const sign = l.kind === "add" ? "+" : l.kind === "del" ? "-" : " ";
        out.push(`${no} ${sign} ${l.text}`);
      }
    }
  }
  let s = out.join("\n");
  if (s.length > maxChars) s = s.slice(0, maxChars) + `\n… [diff truncated at ${maxChars} chars; use get_diff with a path to see one file]`;
  return s;
}

/** Lockfiles, build output and other files nobody reviews by hand. */
const GENERATED = [/(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|Cargo\.lock|go\.sum|composer\.lock|Gemfile\.lock|uv\.lock)$/, /\.min\.(js|css)$/, /\.map$/, /(^|\/)(dist|build|vendor|node_modules|__generated__|\.next)\//, /\.(snap|svg|png|jpe?g|gif|ico|pdf|woff2?)$/];

export function isGenerated(path: string): boolean {
  return GENERATED.some((re) => re.test(path));
}

/**
 * Files the agent should review: generated files dropped, the rest ordered
 * by how much changed, so a large PR spends its budget on the biggest changes.
 */
export function reviewableFiles(files: DiffFile[], maxFiles = 40): { files: DiffFile[]; skipped: string[] } {
  const keep = files.filter((f) => !f.binary && !isGenerated(f.path));
  const skipped = files.filter((f) => !keep.includes(f)).map((f) => f.path);
  keep.sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions));
  return { files: keep.slice(0, maxFiles), skipped: [...skipped, ...keep.slice(maxFiles).map((f) => f.path)] };
}
