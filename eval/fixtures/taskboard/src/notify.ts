import type { Task } from "./tasks.ts";

export interface Sender {
  send(to: string, message: string): Promise<void>;
}

/** Notify every assignee about their task. Returns how many messages were sent. */
export async function notifyAssignees(tasks: Task[], sender: Sender): Promise<number> {
  let sent = 0;
  for (const t of tasks) {
    if (!t.assignee) continue;
    await sender.send(t.assignee, `Task #${t.id} "${t.title}" is ${t.status}`);
    sent++;
  }
  return sent;
}

/** Reject if `p` does not settle within `ms` milliseconds. */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}
