import type { Task } from "./tasks.ts";

export type Role = "viewer" | "member" | "admin";

export interface User {
  id: string;
  role: Role;
}

/** Admins edit anything; members edit unassigned tasks and their own; viewers read only. */
export function canEdit(user: User, task: Task): boolean {
  if (user.role === "admin") return true;
  if (user.role === "viewer") return false;
  return !task.assignee || task.assignee === user.id;
}

export function canDelete(user: User): boolean {
  return user.role === "admin";
}
