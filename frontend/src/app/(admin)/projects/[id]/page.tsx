'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { formatDuration } from '@/lib/tickets';
import {
  Badge,
  ConfirmDialog,
  DetailSkeleton,
  Empty,
  ErrorBanner,
  Modal,
  PageHeader,
  Tabs,
} from '@/components/ui';
import {
  TASK_COLUMNS,
  TASK_PRIORITIES,
  taskPriorityTone,
  taskStatusLabel,
  taskStatusTone,
  type BoardResponse,
  type CycleType,
  type GraphEdge,
  type RelationType,
  type TaskItem,
  type TaskPriority,
  type TaskStatus,
} from '@/lib/projects';

type ViewMode = 'board' | 'list' | 'graph';

function DependencyGraph({
  tasks,
  edges,
  onSelect,
}: {
  tasks: TaskItem[];
  edges: GraphEdge[];
  onSelect: (t: TaskItem) => void;
}) {
  // Simple topological layering so blockers appear left of blocked tasks.
  const layout = useMemo(() => {
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const inDeg = new Map<string, number>();
    const children = new Map<string, string[]>();
    for (const t of tasks) {
      inDeg.set(t.id, 0);
      children.set(t.id, []);
    }
    for (const e of edges) {
      if (!byId.has(e.fromId) || !byId.has(e.toId)) continue;
      inDeg.set(e.toId, (inDeg.get(e.toId) ?? 0) + 1);
      children.get(e.fromId)!.push(e.toId);
    }

    const level = new Map<string, number>();
    const queue: string[] = [];
    for (const t of tasks) {
      if ((inDeg.get(t.id) ?? 0) === 0) {
        level.set(t.id, 0);
        queue.push(t.id);
      }
    }
    while (queue.length > 0) {
      const id = queue.shift()!;
      const lvl = level.get(id) ?? 0;
      for (const next of children.get(id) ?? []) {
        const nextLvl = Math.max(level.get(next) ?? 0, lvl + 1);
        level.set(next, nextLvl);
        inDeg.set(next, (inDeg.get(next) ?? 1) - 1);
        if ((inDeg.get(next) ?? 0) <= 0) queue.push(next);
      }
    }

    const cols = new Map<number, TaskItem[]>();
    for (const t of tasks) {
      const col = level.get(t.id) ?? 0;
      const list = cols.get(col) ?? [];
      list.push(t);
      cols.set(col, list);
    }

    const nodeW = 210;
    const nodeH = 64;
    const colGap = 270;
    const rowGap = 86;
    const nodes: { task: TaskItem; x: number; y: number }[] = [];
    const pos = new Map<string, { x: number; y: number }>();
    let maxCol = 0;
    let maxRows = 1;

    for (const [colIdx, list] of cols.entries()) {
      maxCol = Math.max(maxCol, colIdx);
      maxRows = Math.max(maxRows, list.length);
      list.forEach((task, rowIdx) => {
        const x = 24 + colIdx * colGap;
        const y = 24 + rowIdx * rowGap;
        nodes.push({ task, x, y });
        pos.set(task.id, { x, y });
      });
    }

    return {
      nodes,
      pos,
      nodeW,
      nodeH,
      width: Math.max(760, 48 + (maxCol + 1) * colGap),
      height: Math.max(300, 48 + maxRows * rowGap),
    };
  }, [tasks, edges]);

  if (tasks.length === 0) {
    return (
      <Empty
        title="No tasks to graph"
        detail="Create tasks and link blockers to visualize dependencies."
      />
    );
  }

  return (
    <div className="graph-wrap">
      <svg width={layout.width} height={layout.height} role="img" aria-label="Task dependency graph">
        <defs>
          <marker id="dep-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#8b5cf6" />
          </marker>
        </defs>
        {edges.map((e, idx) => {
          const from = layout.pos.get(e.fromId);
          const to = layout.pos.get(e.toId);
          if (!from || !to) return null;
          const x1 = from.x + layout.nodeW;
          const y1 = from.y + layout.nodeH / 2;
          const x2 = to.x;
          const y2 = to.y + layout.nodeH / 2;
          const midX = (x1 + x2) / 2;
          return (
            <path
              key={`${e.fromId}-${e.toId}-${idx}`}
              d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
              fill="none"
              stroke="#8b5cf6"
              strokeWidth={1.75}
              strokeOpacity={0.85}
              markerEnd="url(#dep-arrow)"
            />
          );
        })}
        {layout.nodes.map(({ task, x, y }) => {
          const isBlocked = task.blockedByCodes.length > 0 && task.status !== 'done';
          const stroke = task.status === 'done' ? '#22c55e' : isBlocked ? '#f59e0b' : '#334155';
          return (
            <g
              key={task.id}
              transform={`translate(${x}, ${y})`}
              onClick={() => onSelect(task)}
              style={{ cursor: 'pointer' }}
            >
              <rect
                width={layout.nodeW}
                height={layout.nodeH}
                rx={10}
                fill="#111827"
                stroke={stroke}
                strokeWidth={1.5}
              />
              <text x={12} y={24} fill="#94a3b8" fontSize={11} fontWeight={600}>
                {task.code} · {taskStatusLabel(task.status)}
              </text>
              <text x={12} y={44} fill="#f8fafc" fontSize={12.5} fontWeight={500}>
                {task.title.length > 26 ? `${task.title.slice(0, 26)}…` : task.title}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function ProjectDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const projectId = params?.id;

  const [data, setData] = useState<BoardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [view, setView] = useState<ViewMode>('board');
  const [cycleFilter, setCycleFilter] = useState<string>('');
  const [onlyBlocked, setOnlyBlocked] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [dragCol, setDragCol] = useState<TaskStatus | null>(null);

  // Modals
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newStatus, setNewStatus] = useState<TaskStatus>('todo');
  const [newPriority, setNewPriority] = useState<TaskPriority>('medium');
  const [newAssignee, setNewAssignee] = useState('');
  const [newCycle, setNewCycle] = useState('');
  const [newDue, setNewDue] = useState('');
  const [newEstHours, setNewEstHours] = useState('');
  const [creatingTask, setCreatingTask] = useState(false);

  const [cycleModalOpen, setCycleModalOpen] = useState(false);
  const [cycType, setCycType] = useState<CycleType>('sprint');
  const [cycName, setCycName] = useState('');
  const [cycGoal, setCycGoal] = useState('');
  const [cycStart, setCycStart] = useState('');
  const [cycTarget, setCycTarget] = useState('');
  const [creatingCycle, setCreatingCycle] = useState(false);

  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editStatus, setEditStatus] = useState<TaskStatus>('todo');
  const [editPriority, setEditPriority] = useState<TaskPriority>('medium');
  const [editAssignee, setEditAssignee] = useState('');
  const [editCycle, setEditCycle] = useState('');
  const [editDue, setEditDue] = useState('');
  const [editEst, setEditEst] = useState('');
  const [editLogged, setEditLogged] = useState('');
  const [savingTask, setSavingTask] = useState(false);
  const [depTarget, setDepTarget] = useState('');
  const [depType, setDepType] = useState<RelationType>('blocks');
  const [depError, setDepError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [projName, setProjName] = useState('');
  const [projDesc, setProjDesc] = useState('');
  const [projStatus, setProjStatus] = useState<'active' | 'archived'>('active');
  const [savingProj, setSavingProj] = useState(false);
  const [confirmDeleteProj, setConfirmDeleteProj] = useState(false);

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError('');
    try {
      const qs = cycleFilter ? `?cycleId=${encodeURIComponent(cycleFilter)}` : '';
      const res = await api<BoardResponse>(`/projects/${projectId}/board${qs}`);
      setData(res);
      if (selectedTask) {
        const fresh = res.tasks.find((t) => t.id === selectedTask.id) || null;
        setSelectedTask(fresh);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load project');
    } finally {
      setLoading(false);
    }
  }, [projectId, cycleFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void load();
  }, [load]);

  function openInspector(task: TaskItem) {
    setSelectedTask(task);
    setEditTitle(task.title);
    setEditDesc(task.description);
    setEditStatus(task.status);
    setEditPriority(task.priority);
    setEditAssignee(task.assigneeId || '');
    setEditCycle(task.cycleId || '');
    setEditDue(task.dueDate || '');
    setEditEst(task.estimatedMinutes ? String(task.estimatedMinutes) : '');
    setEditLogged(task.loggedMinutes ? String(task.loggedMinutes) : '');
    setDepTarget('');
    setDepError('');
  }

  async function moveTask(taskId: string, nextStatus: TaskStatus) {
    setError('');
    setNotice('');
    try {
      const res = await api<{ item: TaskItem; warnings?: string[] }>(`/tasks/${taskId}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      if (res.warnings?.length) setNotice(res.warnings[0]);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to move task');
    }
  }

  async function createTask(e: React.FormEvent) {
    e.preventDefault();
    if (!projectId) return;
    setCreatingTask(true);
    setError('');
    try {
      await api(`/projects/${projectId}/tasks`, {
        method: 'POST',
        body: {
          title: newTitle.trim(),
          description: newDesc.trim() || undefined,
          status: newStatus,
          priority: newPriority,
          assigneeId: newAssignee || null,
          cycleId: newCycle || null,
          dueDate: newDue || null,
          estimatedMinutes: newEstHours ? Math.max(0, Math.round(Number(newEstHours) * 60)) : 0,
        },
      });
      setTaskModalOpen(false);
      setNewTitle('');
      setNewDesc('');
      setNewDue('');
      setNewEstHours('');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to create task');
    } finally {
      setCreatingTask(false);
    }
  }

  async function createCycle(e: React.FormEvent) {
    e.preventDefault();
    if (!projectId) return;
    setCreatingCycle(true);
    setError('');
    try {
      await api(`/projects/${projectId}/cycles`, {
        method: 'POST',
        body: {
          type: cycType,
          name: cycName.trim(),
          goal: cycGoal.trim() || undefined,
          startDate: cycStart || undefined,
          targetDate: cycTarget || undefined,
        },
      });
      setCycleModalOpen(false);
      setCycName('');
      setCycGoal('');
      setCycStart('');
      setCycTarget('');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to create sprint/milestone');
    } finally {
      setCreatingCycle(false);
    }
  }

  async function saveTask() {
    if (!selectedTask) return;
    setSavingTask(true);
    setError('');
    try {
      const res = await api<{ item: TaskItem; warnings?: string[] }>(`/tasks/${selectedTask.id}`, {
        method: 'PATCH',
        body: {
          title: editTitle.trim(),
          description: editDesc.trim() || null,
          status: editStatus,
          priority: editPriority,
          assigneeId: editAssignee || null,
          cycleId: editCycle || null,
          dueDate: editDue || null,
          estimatedMinutes: editEst ? Math.max(0, Number(editEst)) : 0,
          loggedMinutes: editLogged ? Math.max(0, Number(editLogged)) : 0,
        },
      });
      if (res.warnings?.length) setNotice(res.warnings[0]);
      setSelectedTask(null);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to update task');
    } finally {
      setSavingTask(false);
    }
  }

  async function deleteTask() {
    if (!selectedTask) return;
    setSavingTask(true);
    try {
      await api(`/tasks/${selectedTask.id}`, { method: 'DELETE' });
      setConfirmDelete(false);
      setSelectedTask(null);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete task');
    } finally {
      setSavingTask(false);
    }
  }

  async function addDependency() {
    if (!selectedTask || !depTarget) return;
    setDepError('');
    try {
      await api(`/tasks/${selectedTask.id}/dependencies`, {
        method: 'POST',
        body: { dependsOnTaskId: depTarget, relationType: depType },
      });
      setDepTarget('');
      await load();
    } catch (err: any) {
      setDepError(err?.message || 'Failed to add dependency');
    }
  }

  async function removeDependency(dependsOnTaskId: string) {
    if (!selectedTask) return;
    setDepError('');
    try {
      await api(`/tasks/${selectedTask.id}/dependencies/${dependsOnTaskId}`, { method: 'DELETE' });
      await load();
    } catch (err: any) {
      setDepError(err?.message || 'Failed to remove dependency');
    }
  }

  async function updateCycleStatus(cycleId: string, nextStatus: 'active' | 'completed') {
    try {
      await api(`/cycles/${cycleId}`, { method: 'PATCH', body: { status: nextStatus } });
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to update cycle');
    }
  }

  function openSettings() {
    if (!data) return;
    setProjName(data.project.name);
    setProjDesc(data.project.description || '');
    setProjStatus(data.project.status === 'archived' ? 'archived' : 'active');
    setSettingsOpen(true);
  }

  async function saveProjectSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!projectId) return;
    setSavingProj(true);
    setError('');
    try {
      await api(`/projects/${projectId}`, {
        method: 'PATCH',
        body: {
          name: projName.trim(),
          description: projDesc.trim() || null,
          status: projStatus,
        },
      });
      setSettingsOpen(false);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to update project');
    } finally {
      setSavingProj(false);
    }
  }

  async function deleteProject() {
    if (!projectId) return;
    setSavingProj(true);
    setError('');
    try {
      await api(`/projects/${projectId}`, { method: 'DELETE' });
      router.push('/projects');
    } catch (err: any) {
      setError(err?.message || 'Failed to delete project');
      setSavingProj(false);
    }
  }

  const visibleTasks = useMemo(() => {
    const list = data?.tasks || [];
    return list.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (onlyBlocked && (t.blockedByCodes.length === 0 || t.status === 'done')) return false;
      return true;
    });
  }, [data?.tasks, statusFilter, onlyBlocked]);

  if (loading && !data) {
    return <DetailSkeleton label="Loading project board" />;
  }

  if (error && !data) {
    return (
      <ErrorBanner
        title="Could not load project"
        message={error}
        actions={<Link href="/projects" className="btn btn-sm">Back to projects</Link>}
      />
    );
  }

  if (!data) return null;

  return (
    <div className="stack">
      <PageHeader
        back={<Link href="/projects" className="back-link">← Back to projects</Link>}
        title={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Badge kind="purple">{data.project.keyPrefix}</Badge>
            <span>{data.project.name}</span>
          </span>
        }
        subtitle={data.project.description || 'Organize tasks, sprints, milestones, and blocking dependencies.'}
        actions={
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={openSettings}>
              Settings
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setCycleModalOpen(true)}>
              New sprint / milestone
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setTaskModalOpen(true)}>
              New task
            </button>
          </>
        }
      />

      {error && <ErrorBanner message={error} />}
      {notice && (
        <div className="error-banner" style={{ background: 'var(--warn-soft)', borderColor: 'var(--warn-border)', color: 'var(--warn-text)' }} role="status">
          {notice}
        </div>
      )}

      {/* Sprints & Milestones strip */}
      <div className="cycles-strip">
        <button
          type="button"
          className={`cycle-pill${cycleFilter === '' ? ' active' : ''}`}
          onClick={() => setCycleFilter('')}
        >
          All tasks
        </button>
        {data.cycles.map((c) => (
          <div
            key={c.id}
            className={`cycle-pill${cycleFilter === c.id ? ' active' : ''}`}
            onClick={() => setCycleFilter(c.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter') setCycleFilter(c.id); }}
          >
            <Badge kind={c.type === 'sprint' ? 'cyan' : 'amber'}>{c.type}</Badge>
            <span style={{ fontWeight: 500 }}>{c.name}</span>
            <span className="tabular muted">{c.progressPct}%</span>
            {c.status === 'planned' && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ minHeight: 22, padding: '2px 6px', fontSize: 11 }}
                onClick={(e) => { e.stopPropagation(); void updateCycleStatus(c.id, 'active'); }}
              >
                Start
              </button>
            )}
            {c.status === 'active' && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ minHeight: 22, padding: '2px 6px', fontSize: 11, color: 'var(--ok-text)' }}
                onClick={(e) => { e.stopPropagation(); void updateCycleStatus(c.id, 'completed'); }}
              >
                Complete
              </button>
            )}
          </div>
        ))}
      </div>

      {/* View Switcher & Filters */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <Tabs<ViewMode>
          ariaLabel="Project view"
          value={view}
          onChange={setView}
          items={[
            { value: 'board', label: 'Board' },
            { value: 'list', label: 'List' },
            { value: 'graph', label: 'Dependencies' },
          ]}
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          {view === 'list' && (
            <select
              className="select"
              style={{ width: 'auto', minHeight: 34, fontSize: 13 }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All statuses</option>
              {TASK_COLUMNS.map((c) => (
                <option key={c.key} value={c.key}>{c.label}</option>
              ))}
            </select>
          )}
          <label className="checkbox-row">
            <input type="checkbox" checked={onlyBlocked} onChange={(e) => setOnlyBlocked(e.target.checked)} />
            <span>Blocked only</span>
          </label>
        </div>
      </div>

      {/* BOARD VIEW */}
      {view === 'board' && (
        <div className="board-grid">
          {TASK_COLUMNS.map((col) => {
            const colTasks = visibleTasks.filter((t) => t.status === col.key);
            return (
              <section
                key={col.key}
                className={`board-col${dragCol === col.key ? ' dragover' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragCol(col.key);
                }}
                onDragLeave={() => setDragCol(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragCol(null);
                  const id = dragTaskId || e.dataTransfer.getData('text/plain');
                  if (id) void moveTask(id, col.key);
                  setDragTaskId(null);
                }}
              >
                <div className="board-col-head">
                  <span>{col.label}</span>
                  <span className="board-count">{colTasks.length}</span>
                </div>
                {colTasks.map((task) => {
                  const isBlocked = task.blockedByCodes.length > 0 && task.status !== 'done';
                  return (
                    <button
                      key={task.id}
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        setDragTaskId(task.id);
                        e.dataTransfer.setData('text/plain', task.id);
                      }}
                      onClick={() => openInspector(task)}
                      className="task-card"
                    >
                      <div className="task-card-top">
                        <span className="mono muted">{task.code}</span>
                        <Badge kind={taskPriorityTone(task.priority)}>{task.priority}</Badge>
                      </div>
                      <div className="task-card-title">{task.title}</div>
                      {isBlocked && (
                        <div style={{ fontSize: 11.5, color: 'var(--warn-text)' }}>
                          Blocked by {task.blockedByCodes.join(', ')}
                        </div>
                      )}
                      {task.sourceTicketNumber && (
                        <div style={{ fontSize: 11.5, color: 'var(--accent-2-text)' }}>
                          Linked: {task.sourceTicketNumber}
                        </div>
                      )}
                      <div className="task-card-meta">
                        <span>{task.assigneeName || 'Unassigned'}</span>
                        <span>{task.dueDate || (task.estimatedMinutes ? formatDuration(task.estimatedMinutes) : '—')}</span>
                      </div>
                    </button>
                  );
                })}
              </section>
            );
          })}
        </div>
      )}

      {/* LIST VIEW */}
      {view === 'list' && (
        <div className="panel">
          <div className="table-wrap">
            {visibleTasks.length === 0 ? (
              <Empty title="No matching tasks" detail="Adjust filters or create a new task." />
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Status</th>
                    <th>Priority</th>
                    <th>Cycle</th>
                    <th>Assignee</th>
                    <th>Dependencies</th>
                    <th>Due</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleTasks.map((t) => (
                    <tr key={t.id} className="row-link" onClick={() => openInspector(t)}>
                      <td>
                        <div className="cell-primary">
                          <span className="mono muted" style={{ marginRight: 8 }}>{t.code}</span>
                          {t.title}
                        </div>
                        {t.sourceTicketNumber && (
                          <div className="cell-secondary">{t.sourceTicketNumber}</div>
                        )}
                      </td>
                      <td>
                        <Badge kind={taskStatusTone(t.status)}>{taskStatusLabel(t.status)}</Badge>
                      </td>
                      <td>
                        <Badge kind={taskPriorityTone(t.priority)}>{t.priority}</Badge>
                      </td>
                      <td className="muted">{t.cycleName || '—'}</td>
                      <td className="muted">{t.assigneeName || 'Unassigned'}</td>
                      <td>
                        <div className="pill-list">
                          {t.blockedByCodes.length > 0 && (
                            <Badge kind="amber">Blocked: {t.blockedByCodes.join(', ')}</Badge>
                          )}
                          {t.blocksCodes.length > 0 && (
                            <Badge kind="purple">Blocks: {t.blocksCodes.join(', ')}</Badge>
                          )}
                          {t.blockedByCodes.length === 0 && t.blocksCodes.length === 0 && (
                            <span className="muted">—</span>
                          )}
                        </div>
                      </td>
                      <td className="muted tabular">{t.dueDate || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* DEPENDENCY GRAPH VIEW */}
      {view === 'graph' && (
        <DependencyGraph tasks={visibleTasks} edges={data.graphEdges} onSelect={openInspector} />
      )}

      {/* NEW TASK MODAL */}
      <Modal
        open={taskModalOpen}
        title="New task"
        onClose={() => setTaskModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setTaskModalOpen(false)}>Cancel</button>
            <button type="submit" form="new-task-form" className="btn btn-primary btn-sm" disabled={creatingTask}>
              {creatingTask ? 'Creating…' : 'Create task'}
            </button>
          </>
        }
      >
        <form id="new-task-form" onSubmit={createTask}>
          <div className="field">
            <label htmlFor="t-title">Title</label>
            <input id="t-title" className="input" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Implement API auth" required />
          </div>
          <div className="form-row">
            <div className="field">
              <label htmlFor="t-status">Status</label>
              <select id="t-status" className="select" value={newStatus} onChange={(e) => setNewStatus(e.target.value as TaskStatus)}>
                {TASK_COLUMNS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="t-priority">Priority</label>
              <select id="t-priority" className="select" value={newPriority} onChange={(e) => setNewPriority(e.target.value as TaskPriority)}>
                {TASK_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
          </div>
          <div className="form-row">
            <div className="field">
              <label htmlFor="t-assignee">Assignee</label>
              <select id="t-assignee" className="select" value={newAssignee} onChange={(e) => setNewAssignee(e.target.value)}>
                <option value="">Unassigned</option>
                {data.agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="t-cycle">Sprint / Milestone</label>
              <select id="t-cycle" className="select" value={newCycle} onChange={(e) => setNewCycle(e.target.value)}>
                <option value="">None</option>
                {data.cycles.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.type})</option>)}
              </select>
            </div>
          </div>
          <div className="form-row">
            <div className="field">
              <label htmlFor="t-due">Due date</label>
              <input id="t-due" className="input tabular" type="date" value={newDue} onChange={(e) => setNewDue(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="t-est">Estimated hours</label>
              <input id="t-est" className="input tabular" type="number" min={0} step="0.5" placeholder="e.g. 4" value={newEstHours} onChange={(e) => setNewEstHours(e.target.value)} />
            </div>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="t-desc">Description</label>
            <textarea id="t-desc" className="input" style={{ minHeight: 80 }} value={newDesc} onChange={(e) => setNewDesc(e.target.value)} />
          </div>
        </form>
      </Modal>

      {/* NEW CYCLE MODAL */}
      <Modal
        open={cycleModalOpen}
        title="New sprint or milestone"
        onClose={() => setCycleModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCycleModalOpen(false)}>Cancel</button>
            <button type="submit" form="new-cycle-form" className="btn btn-primary btn-sm" disabled={creatingCycle}>
              {creatingCycle ? 'Creating…' : 'Create'}
            </button>
          </>
        }
      >
        <form id="new-cycle-form" onSubmit={createCycle}>
          <div className="form-row">
            <div className="field">
              <label htmlFor="c-type">Type</label>
              <select id="c-type" className="select" value={cycType} onChange={(e) => setCycType(e.target.value as CycleType)}>
                <option value="sprint">Sprint</option>
                <option value="milestone">Milestone</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="c-name">Name</label>
              <input id="c-name" className="input" value={cycName} onChange={(e) => setCycName(e.target.value)} placeholder="Sprint 14" required />
            </div>
          </div>
          <div className="form-row">
            <div className="field">
              <label htmlFor="c-start">Start date</label>
              <input id="c-start" className="input tabular" type="date" value={cycStart} onChange={(e) => setCycStart(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="c-target">Target date</label>
              <input id="c-target" className="input tabular" type="date" value={cycTarget} onChange={(e) => setCycTarget(e.target.value)} />
            </div>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="c-goal">Goal</label>
            <textarea id="c-goal" className="input" style={{ minHeight: 72 }} value={cycGoal} onChange={(e) => setCycGoal(e.target.value)} placeholder="What should be achieved?" />
          </div>
        </form>
      </Modal>

      {/* TASK INSPECTOR MODAL */}
      <Modal
        open={selectedTask !== null}
        title={selectedTask ? `${selectedTask.code} · Task inspector` : 'Task'}
        size="lg"
        onClose={() => setSelectedTask(null)}
        footer={
          <>
            <button type="button" className="btn btn-danger btn-sm" style={{ marginRight: 'auto' }} onClick={() => setConfirmDelete(true)}>
              Delete
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedTask(null)}>Cancel</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void saveTask()} disabled={savingTask}>
              {savingTask ? 'Saving…' : 'Save changes'}
            </button>
          </>
        }
      >
        {selectedTask && (
          <div className="stack" style={{ gap: 14 }}>
            {selectedTask.sourceTicketId && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderRadius: 6, background: 'var(--accent-2-soft)', border: '1px solid var(--accent-2-border)' }}>
                <span style={{ fontSize: 13, color: 'var(--accent-2-text)' }}>
                  Linked ticket: <strong>{selectedTask.sourceTicketNumber}</strong> ({selectedTask.sourceTicketStatus})
                </span>
                <Link href={`/support/${selectedTask.sourceTicketId}`} className="link" style={{ fontSize: 12.5 }}>
                  Open ticket →
                </Link>
              </div>
            )}

            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="e-title">Title</label>
              <input id="e-title" className="input" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
            </div>

            <div className="form-row" style={{ marginBottom: 0 }}>
              <div className="field">
                <label htmlFor="e-status">Status</label>
                <select id="e-status" className="select" value={editStatus} onChange={(e) => setEditStatus(e.target.value as TaskStatus)}>
                  {TASK_COLUMNS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="e-priority">Priority</label>
                <select id="e-priority" className="select" value={editPriority} onChange={(e) => setEditPriority(e.target.value as TaskPriority)}>
                  {TASK_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
            </div>

            <div className="form-row" style={{ marginBottom: 0 }}>
              <div className="field">
                <label htmlFor="e-assignee">Assignee</label>
                <select id="e-assignee" className="select" value={editAssignee} onChange={(e) => setEditAssignee(e.target.value)}>
                  <option value="">Unassigned</option>
                  {data.agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="e-cycle">Sprint / Milestone</label>
                <select id="e-cycle" className="select" value={editCycle} onChange={(e) => setEditCycle(e.target.value)}>
                  <option value="">None</option>
                  {data.cycles.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.type})</option>)}
                </select>
              </div>
            </div>

            <div className="form-row" style={{ gridTemplateColumns: '1fr 1fr 1fr', marginBottom: 0 }}>
              <div className="field">
                <label htmlFor="e-due">Due date</label>
                <input id="e-due" className="input tabular" type="date" value={editDue} onChange={(e) => setEditDue(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="e-est">Est. (min)</label>
                <input id="e-est" className="input tabular" type="number" min={0} value={editEst} onChange={(e) => setEditEst(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="e-log">Logged (min)</label>
                <input id="e-log" className="input tabular" type="number" min={0} value={editLogged} onChange={(e) => setEditLogged(e.target.value)} />
              </div>
            </div>

            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="e-desc">Description</label>
              <textarea id="e-desc" className="input" style={{ minHeight: 72 }} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
            </div>

            <div style={{ borderTop: '1px solid var(--line-subtle)', paddingTop: 14 }}>
              <div className="label" style={{ marginBottom: 8 }}>Dependencies (DAG-validated)</div>
              {depError && <div style={{ marginBottom: 8 }}><ErrorBanner message={depError} /></div>}

              <div className="pill-list" style={{ marginBottom: 10 }}>
                {selectedTask.blockedBy.length === 0 ? (
                  <span className="small muted">No upstream blockers.</span>
                ) : (
                  selectedTask.blockedBy.map((b) => (
                    <span key={`${b.taskId}-${b.relationType}`} className="td-tag-chip">
                      <span>{b.relationType === 'blocks' ? 'Blocked by' : b.relationType} {b.code}</span>
                      <button type="button" className="td-tag-remove" onClick={() => void removeDependency(b.taskId)} aria-label={`Remove ${b.code}`}>
                        ×
                      </button>
                    </span>
                  ))
                )}
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <select className="select" style={{ flex: 1, minWidth: 160, minHeight: 34, fontSize: 13 }} value={depTarget} onChange={(e) => setDepTarget(e.target.value)}>
                  <option value="">Select task…</option>
                  {data.tasks
                    .filter((t) => t.id !== selectedTask.id)
                    .map((t) => (
                      <option key={t.id} value={t.id}>{t.code} · {t.title}</option>
                    ))}
                </select>
                <select className="select" style={{ width: 130, minHeight: 34, fontSize: 13 }} value={depType} onChange={(e) => setDepType(e.target.value as RelationType)}>
                  <option value="blocks">Blocked by</option>
                  <option value="relates_to">Relates to</option>
                  <option value="duplicates">Duplicates</option>
                </select>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void addDependency()} disabled={!depTarget}>
                  Add link
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete task"
        message={<>Delete <strong>{selectedTask?.code}</strong>? All linked dependencies will be removed.</>}
        confirmLabel="Delete"
        danger
        busy={savingTask}
        onConfirm={() => void deleteTask()}
        onCancel={() => setConfirmDelete(false)}
      />

      <Modal
        open={settingsOpen}
        title="Project settings"
        onClose={() => setSettingsOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-danger btn-sm" style={{ marginRight: 'auto' }} onClick={() => setConfirmDeleteProj(true)}>
              Delete project
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSettingsOpen(false)}>
              Cancel
            </button>
            <button type="submit" form="proj-settings-form" className="btn btn-primary btn-sm" disabled={savingProj}>
              {savingProj ? 'Saving…' : 'Save changes'}
            </button>
          </>
        }
      >
        <form id="proj-settings-form" onSubmit={saveProjectSettings}>
          <div className="field">
            <label htmlFor="ps-name">Project name</label>
            <input id="ps-name" className="input" value={projName} onChange={(e) => setProjName(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="ps-status">Status</label>
            <select id="ps-status" className="select" value={projStatus} onChange={(e) => setProjStatus(e.target.value as 'active' | 'archived')}>
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </select>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="ps-desc">Description</label>
            <textarea id="ps-desc" className="input" style={{ minHeight: 80 }} value={projDesc} onChange={(e) => setProjDesc(e.target.value)} />
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmDeleteProj}
        title="Delete project"
        message={<>Delete <strong>{data.project.name}</strong> and all of its sprints, tasks, and dependencies? This cannot be undone.</>}
        confirmLabel="Delete project"
        danger
        busy={savingProj}
        onConfirm={() => void deleteProject()}
        onCancel={() => setConfirmDeleteProj(false)}
      />
    </div>
  );
}
