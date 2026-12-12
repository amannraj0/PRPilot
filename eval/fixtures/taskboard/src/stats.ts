import type { Task } from "./tasks.ts";

export function completionRate(tasks: Task[]): number {
  if (tasks.length === 0) return 0;
  return tasks.filter((t) => t.status === "done").length / tasks.length;
}

export function byAssignee(tasks: Task[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of tasks) {
    const key = t.assignee ?? "unassigned";
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}
