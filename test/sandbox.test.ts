import { describe, it, expect } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ProcessSandbox, DockerSandbox, dockerAvailable, summariseTestOutput } from "../src/core/sandbox.ts";

async function dir() {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), "prpilot-sbx-"));
  await fs.writeFile(path.join(d, "net.py"), "import socket\ntry:\n    socket.create_connection(('1.1.1.1', 80), 2)\n    print('NETWORK-OPEN')\nexcept OSError as e:\n    print('NETWORK-BLOCKED', e)\n");
  return d;
}

describe("ProcessSandbox", () => {
  it("has no network", async () => {
    const r = await new ProcessSandbox().run(await dir(), "python3 net.py");
    if (!(await ProcessSandbox.canIsolateNetwork())) return; // CI without user namespaces
    expect(r.output).toContain("NETWORK-BLOCKED");
    expect(r.isolation).toContain("netns");
  });
  it("kills runaway tests at the timeout", async () => {
    const r = await new ProcessSandbox().run(await dir(), "sleep 30", { limits: { timeoutSec: 1 } });
    expect(r.timedOut).toBe(true);
    expect(r.durationMs).toBeLessThan(5000);
  });
  it("cannot modify the checkout it was given", async () => {
    const d = await dir();
    await new ProcessSandbox().run(d, "rm net.py && echo gone");
    await expect(fs.stat(path.join(d, "net.py"))).resolves.toBeTruthy();
  });
});

describe.runIf(await dockerAvailable() && !!process.env.PRPILOT_DOCKER_IMAGE)("DockerSandbox", () => {
  it("runs with --network none and limits", async () => {
    const r = await new DockerSandbox(process.env.PRPILOT_DOCKER_IMAGE).run(await dir(), "python3 net.py || python net.py");
    expect(r.output).toContain("NETWORK-BLOCKED");
    expect(r.isolation).toMatch(/network=none, cpus=1/);
  }, 60_000);
});

describe("summariseTestOutput", () => {
  it("parses unittest failures with locations", () => {
    const out = `F.\n======================================================================\nFAIL: test_add (tests.test_calc.T.test_add)\n----------------------------------------------------------------------\nTraceback (most recent call last):\n  File "/work/tests/test_calc.py", line 6, in test_add\n    self.assertEqual(add(2, 2), 4)\nAssertionError: 0 != 4\n\n----------------------------------------------------------------------\nRan 2 tests in 0.001s\n\nFAILED (failures=1)\n`;
    const s = summariseTestOutput({ exitCode: 1, timedOut: false, durationMs: 5, output: out, isolation: "" });
    expect(s.passed).toBe(false);
    expect(s.counts).toMatchObject({ ran: 2, failed: 1 });
    expect(s.failures[0]).toMatchObject({ name: "tests.test_calc.T.test_add", location: { path: "tests/test_calc.py", line: 6 } });
  });
  it("parses node:test TAP output", () => {
    const out = `TAP version 13\n# Subtest: roles\nnot ok 1 - roles\n  ---\n  duration_ms: 1.2\n  location: '/work/test/permissions.test.ts:6:1'\n  failureType: 'testCodeFailure'\n  error: |-\n    Expected values to be strictly equal:\n  ...\n1..1\n# tests 1\n# pass 0\n# fail 1\n`;
    const s = summariseTestOutput({ exitCode: 1, timedOut: false, durationMs: 5, output: out, isolation: "" });
    expect(s.counts).toMatchObject({ ran: 1, passed: 0, failed: 1 });
    expect(s.failures[0].name).toBe("roles");
    expect(s.failures[0].location).toEqual({ path: "test/permissions.test.ts", line: 6 });
  });
});
