import { prisma } from '../db/index.js';

export interface DependencyEdge {
  taskId: string;
  dependsOnTaskId: string;
}

/**
 * Checks whether adding (taskId -> dependsOnTaskId) keeps the project's
 * blocking dependency graph a valid DAG (no cycles, no self-dependencies).
 */
export async function canAddDependency(
  tenantId: string,
  projectId: string,
  taskId: string,
  dependsOnTaskId: string,
  relationType: string
): Promise<{ allowed: boolean; reason?: string }> {
  if (taskId === dependsOnTaskId) {
    return { allowed: false, reason: 'A task cannot depend on itself.' };
  }

  // Only "blocks" edges enforce strict DAG acyclicity.
  if (relationType !== 'blocks') {
    return { allowed: true };
  }

  const edges = await prisma.taskDependency.findMany({
    where: { tenantId, projectId, relationType: 'blocks' },
    select: { taskId: true, dependsOnTaskId: true },
  });

  const adj = new Map<string, string[]>();
  for (const edge of edges) {
    const list = adj.get(edge.taskId) ?? [];
    list.push(edge.dependsOnTaskId);
    adj.set(edge.taskId, list);
  }

  // If dependsOnTaskId can already reach taskId, adding taskId -> dependsOnTaskId creates a cycle.
  const visited = new Set<string>();
  const queue: string[] = [dependsOnTaskId];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === taskId) {
      return {
        allowed: false,
        reason: 'Circular dependency detected (DAG violation).',
      };
    }
    if (visited.has(current)) continue;
    visited.add(current);

    for (const next of adj.get(current) ?? []) {
      if (!visited.has(next)) queue.push(next);
    }
  }

  return { allowed: true };
}
