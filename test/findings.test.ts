import { describe, it, expect } from "vitest";
import { dedupeAndRank, ReviewSchema, reviewJsonSchema, normaliseTitle } from "../src/core/findings.ts";
import { parseUnifiedDiff } from "../src/core/diff.ts";

const files = parseUnifiedDiff(`diff --git a/a.py b/a.py
--- a/a.py
+++ b/a.py
@@ -1,4 +1,6 @@
 one
-two
+TWO
+three
 four
+five
 six
`);
const base = { category: "bug" as const, body: "explained in enough detail", confidence: 0.9 };

describe("dedupeAndRank", () => {
  it("merges near-duplicates and keeps the strongest", () => {
    const { kept, dropped } = dedupeAndRank([
      { ...base, path: "a.py", line: 2, severity: "medium", title: "Off by one in loop" },
      { ...base, path: "a.py", line: 3, severity: "high", title: "Loop is off by one", evidence: "test fails" },
      { ...base, path: "a.py", line: 5, severity: "low", category: "style", title: "Naming", body: "variable name five is unclear" },
    ], files);
    expect(kept.map((k) => [k.line, k.severity])).toEqual([[3, "high"], [5, "low"]]);
    expect(kept[0].mergedFrom).toBe(2);
    expect(dropped.map((d) => d.reason)).toContain("duplicate");
  });
  it("drops low confidence, ignored paths and suppressed titles", () => {
    const { kept, dropped } = dedupeAndRank([
      { ...base, path: "a.py", line: 2, severity: "high", title: "Unsure", confidence: 0.2 },
      { ...base, path: "docs/x.md", line: 1, severity: "high", title: "Docs" },
      { ...base, path: "a.py", line: 5, severity: "high", title: "Uses float for money" },
    ], files, { minConfidence: 0.5, maxComments: 10, maxNits: 1, ignorePaths: ["docs/**"], suppressed: [normaliseTitle("uses FLOAT for money")] });
    expect(kept).toEqual([]);
    expect(dropped.map((d) => d.reason)).toEqual(["confidence 0.2 < 0.5", "path ignored by repo config", "previously marked as false positive"]);
  });
  it("anchors inline comments only on diff lines and caps nits", () => {
    const { kept } = dedupeAndRank([
      { ...base, path: "a.py", line: 40, severity: "high", title: "Far away" },
      { ...base, path: "a.py", line: 3, severity: "nit", category: "style", title: "nit one" },
      { ...base, path: "a.py", line: 5, severity: "nit", category: "maintainability", title: "nit two" },
    ], files, { minConfidence: 0.5, maxComments: 10, maxNits: 1 });
    expect(kept.find((k) => k.title === "Far away")!.anchor).toBeUndefined();
    expect(kept.filter((k) => k.severity === "nit")).toHaveLength(1);
  });
});

describe("schema", () => {
  it("rejects malformed output and exposes JSON schema", () => {
    expect(ReviewSchema.safeParse({ summary: "x", findings: [{ path: "a", line: 0 }] }).success).toBe(false);
    const js = reviewJsonSchema() as any;
    expect(js.properties.findings.items.required).toContain("severity");
  });
});
