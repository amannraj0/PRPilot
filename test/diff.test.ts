import { describe, it, expect } from "vitest";
import { parseUnifiedDiff, commentableLines, addedLines, snapToDiff, renderDiffForModel } from "../src/core/diff.ts";

const DIFF = `diff --git a/app/pricing.py b/app/pricing.py
index 111..222 100644
--- a/app/pricing.py
+++ b/app/pricing.py
@@ -10,7 +10,8 @@ def bulk_discount(subtotal):
     for threshold, pct in TIERS:
-        if subtotal >= threshold:
+        if subtotal > threshold:
+            log(pct)
             return pct
     return 0
 
 
@@ -40,3 +41,3 @@ def tax():
-    a = 1
+    a = 2
     return a
diff --git a/new.py b/new.py
new file mode 100644
--- /dev/null
+++ b/new.py
@@ -0,0 +1,2 @@
+x = 1
+y = 2
diff --git a/old.py b/gone.py
similarity index 90%
rename from old.py
rename to gone.py
`;

describe("parseUnifiedDiff", () => {
  const files = parseUnifiedDiff(DIFF);
  it("finds every file with status", () => {
    expect(files.map((f) => [f.path, f.status])).toEqual([["app/pricing.py", "modified"], ["new.py", "added"], ["gone.py", "renamed"]]);
  });
  it("tracks new-file line numbers", () => {
    const f = files[0];
    expect([...addedLines(f)]).toEqual([11, 12, 41]);
    expect(commentableLines(f).has(10)).toBe(true);
    expect(commentableLines(f).has(25)).toBe(false);
    expect(f.additions).toBe(3);
    expect(f.deletions).toBe(2);
  });
  it("handles new files", () => {
    expect([...addedLines(files[1])]).toEqual([1, 2]);
  });
  it("snaps lines onto the diff, preferring added lines", () => {
    expect(snapToDiff(files[0], 11)).toBe(11);
    expect(snapToDiff(files[0], 18)).toBe(16);
    expect(snapToDiff(files[0], 30)).toBeUndefined();
  });
  it("renders line numbers for the model", () => {
    const out = renderDiffForModel(files, { only: "app/pricing.py" });
    expect(out).toContain("   11 +         if subtotal > threshold:");
    expect(out).toContain("      -         if subtotal >= threshold:");
    expect(out).not.toContain("new.py");
  });
  it("parses plain diff -u output without git headers", () => {
    const f = parseUnifiedDiff("--- a/x.txt\n+++ b/x.txt\n@@ -1,2 +1,2 @@\n a\n-b\n+c\n--- a/y.txt\n+++ b/y.txt\n@@ -1 +1 @@\n-q\n+r\n");
    expect(f.map((x) => x.path)).toEqual(["x.txt", "y.txt"]);
    expect([...addedLines(f[1])]).toEqual([1]);
  });
});

describe("reviewableFiles", () => {
  it("skips lockfiles and build output and orders by size", async () => {
    const { reviewableFiles } = await import("../src/core/diff.ts");
    const mk = (path: string, n: number) => ({ path, oldPath: path, newPath: path, status: "modified" as const, binary: false, hunks: [], additions: n, deletions: 0 });
    const r = reviewableFiles([mk("package-lock.json", 900), mk("src/a.ts", 3), mk("dist/app.min.js", 50), mk("src/b.ts", 40)]);
    expect(r.files.map((f) => f.path)).toEqual(["src/b.ts", "src/a.ts"]);
    expect(r.skipped).toEqual(["package-lock.json", "dist/app.min.js"]);
  });
});
