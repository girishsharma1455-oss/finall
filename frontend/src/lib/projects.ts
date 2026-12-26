import type { BadgeKind } from '@/components/ui';

export type TaskStatus = 'backlog' | 'todo' | 'in_progress' | 'review' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type CycleType = 'sprint' | 'milestone';
export type CycleStatus = 'planned' | 'active' | 'completed';
export type RelationType = 'blocks' | 'relates_to' | 'duplicates';

export const TASK_COLUMNS: { key: TaskStatus; label: string }[] = [
  { key: 'backlog', label: 'Backlog' },
  { key: 'todo', label: 'To Do' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'review', label: 'Review' },
  { key: 'done', label: 'Done' },
];

export const TASK_PRIORITIES: TaskPriority[] = ['low', 'medium', 'high', 'urgent'];

export type ProjectSummary = {
  id: string;
  keyPrefix: string;
  name: string;
  description: string;
  status: string;
  totalTasks: number;
  doneTasks: number;
  activeCycle: { id: string; name: string; type: CycleType; targetDate: string | null } | null;
  createdAt: string;
  updatedAt: string;
};

export type CycleItem = {
  id: string;
  projectId: string;
  type: CycleType;
  name: string;
  goal: string | null;
  startDate: string | null;
  targetDate: string | null;
  status: CycleStatus;
  totalTasks: number;
  doneTasks: number;
  progressPct: number;
};

export type TaskDepRef = {
  taskId: string;
  code: string;
  title: string;
  status: TaskStatus;
  relationType: RelationType;
};

export type TaskItem = {
  id: string;
  projectId: string;
  cycleId: string | null;
  parentTaskId: string | null;
  sourceTicketId: string | null;
  sourceTicketNumber: string | null;
  sourceTicketStatus: string | null;
  code: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeId: string | null;
  assigneeName: string | null;
  cycleName: string | null;
  startDate: string | null;
  dueDate: string | null;
  estimatedMinutes: number;
  loggedMinutes: number;
  position: number;
  createdAt: string;
  updatedAt: string;
  blockedBy: TaskDepRef[];
  blocks: TaskDepRef[];
  blockedByCodes: string[];
  blocksCodes: string[];
};

export type GraphEdge = { fromId: string; toId: string };
export type ProjectAgent = { id: string; name: string; email: string; role: string };

export type BoardResponse = {
  project: { id: string; keyPrefix: string; name: string; description: string; status: string };
  cycles: CycleItem[];
  tasks: TaskItem[];
  graphEdges: GraphEdge[];
  agents: ProjectAgent[];
};

export function taskPriorityTone(p: TaskPriority): BadgeKind {
  switch (p) {
    case 'urgent': return 'red';
    case 'high': return 'orange';
    case 'medium': return 'amber';
    case 'low': return 'gray';
  }
}

export function taskStatusLabel(s: TaskStatus): string {
  switch (s) {
    case 'backlog': return 'Backlog';
    case 'todo': return 'To Do';
    case 'in_progress': return 'In Progress';
    case 'review': return 'Review';
    case 'done': return 'Done';
  }
}

export function taskStatusTone(s: TaskStatus): BadgeKind {
  switch (s) {
    case 'backlog': return 'gray';
    case 'todo': return 'blue';
    case 'in_progress': return 'amber';
    case 'review': return 'purple';
    case 'done': return 'green';
  }
}
