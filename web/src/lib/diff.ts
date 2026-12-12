export interface Row {
  kind: "hunk" | "add" | "del" | "ctx" | "file";
  text: string;
  oldNo?: number;
  newNo?: number;
  file: string;
}

/** Minimal unified-diff parser for rendering. */
export function parseDiff(diff: string): Row[] {
  const rows: Row[] = [];
  let file = "";
  let o = 0;
  let n = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      file = /b\/(.+)$/.exec(line)?.[1] ?? "";
      rows.push({ kind: "file", text: file, file });
      continue;
    }
    if (line.startsWith("index ") || line.startsWith("--- ") || line.startsWith("+++ ") || line.startsWith("new file") || line.startsWith("deleted file")) continue;
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)/.exec(line);
    if (h) { o = +h[1]; n = +h[2]; rows.push({ kind: "hunk", text: line, file }); continue; }
    if (line.startsWith("+")) rows.push({ kind: "add", text: line.slice(1), newNo: n++, file });
    else if (line.startsWith("-")) rows.push({ kind: "del", text: line.slice(1), oldNo: o++, file });
    else if (line.startsWith(" ")) rows.push({ kind: "ctx", text: line.slice(1), oldNo: o++, newNo: n++, file });
  }
  return rows;
}
