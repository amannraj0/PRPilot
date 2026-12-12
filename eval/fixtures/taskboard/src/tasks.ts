export type Status = "todo" | "doing" | "done";

export interface Task {
  id: number;
  title: string;
  status: Status;
  assignee?: string;
  priority: number; // 1 (highest) .. 5 (lowest)
  due?: string; // ISO date
  tags: string[];
  createdAt: string;
}

export interface NewTask {
  title: string;
  priority?: number;
  assignee?: string;
  due?: string;
  tags?: string[];
}

const TRANSITIONS: Record<Status, Status[]> = {
  todo: ["doing"],
  doing: ["todo", "done"],
  done: [],
};

function copy(t: Task): Task {
  return { ...t, tags: [...t.tags] };
}

export class TaskStore {
  private tasks = new Map<number, Task>();
  private nextId = 1;

  create(input: NewTask, now = new Date()): Task {
    const title = input.title.trim();
    if (!title) throw new Error("title is required");
    const priority = input.priority ?? 3;
    if (!Number.isInteger(priority) || priority < 1 || priority > 5) throw new Error("priority must be 1-5");
    const task: Task = {
      id: this.nextId++,
      title,
      status: "todo",
      priority,
      assignee: input.assignee,
      due: input.due,
      tags: (input.tags ?? []).map((t) => t.toLowerCase()),
      createdAt: now.toISOString(),
    };
    this.tasks.set(task.id, task);
    return copy(task);
  }

  get(id: number): Task | undefined {
    const t = this.tasks.get(id);
    return t ? copy(t) : undefined;
  }

  move(id: number, status: Status): Task {
    const t = this.tasks.get(id);
    if (!t) throw new Error(`task ${id} not found`);
    if (!TRANSITIONS[t.status].includes(status)) throw new Error(`cannot move task from ${t.status} to ${status}`);
    t.status = status;
    return copy(t);
  }

  list(filter: { status?: Status; assignee?: string; tag?: string } = {}): Task[] {
    return [...this.tasks.values()]
      .filter((t) => !filter.status || t.status === filter.status)
      .filter((t) => !filter.assignee || t.assignee === filter.assignee)
      .filter((t) => !filter.tag || t.tags.includes(filter.tag.toLowerCase()))
      .sort((a, b) => a.priority - b.priority || a.id - b.id)
      .map(copy);
  }

  remove(id: number): boolean {
    return this.tasks.delete(id);
  }
}
