export type TicketCategory = 'Bug' | 'Technical Issue' | 'Billing' | 'Feature Request' | 'General';
export type TicketPriority = 'Low' | 'Medium' | 'High' | 'Urgent';
export type TicketStatus = 'Open' | 'In Progress' | 'Resolved' | 'Closed';

export const TICKET_CATEGORIES: TicketCategory[] = ['Bug', 'Technical Issue', 'Billing', 'Feature Request', 'General'];
export const TICKET_PRIORITIES: TicketPriority[] = ['Low', 'Medium', 'High', 'Urgent'];
export const TICKET_STATUSES: TicketStatus[] = ['Open', 'In Progress', 'Resolved', 'Closed'];

export type TicketAttachment = {
  id: string;
  ticketId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
};

export type TicketComment = {
  id: string;
  ticketId: string;
  authorId: string;
  authorName: string;
  authorRole: string;
  message: string;
  isInternal: boolean;
  createdAt: string;
};

export type Ticket = {
  id: string;
  ticketNumber: string;
  userId: string;
  createdByName: string;
  createdByEmail: string;
  subject: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  pageUrl: string | null;
  assignedTo: string | null;
  assigneeName?: string | null;
  assignee?: { id: string; name: string; email: string } | null;
  estimatedMinutes?: number | null;
  completionMinutes?: number | null;
  dueDate?: string | null;
  completedAt?: string | null;
  tags?: string | null;
  createdAt: string;
  updatedAt: string;
  attachmentCount?: number;
  commentCount?: number;
};

export type TicketListResponse = {
  items: Ticket[];
  total: number;
  scope: 'all' | 'mine';
  kpis: { open: number; inProgress: number; urgent: number; resolved: number } | null;
};

export type TicketDetailResponse = {
  item: Ticket;
  attachments: TicketAttachment[];
  comments: TicketComment[];
  permissions: { canManage: boolean; canComment: boolean };
};

export function isTicketAdmin(role: string | null | undefined): boolean {
  return role === 'admin' || role === 'owner';
}

export function priorityTone(priority: TicketPriority): 'green' | 'amber' | 'red' | 'blue' | 'gray' {
  switch (priority) {
    case 'Urgent': return 'red';
    case 'High': return 'amber';
    case 'Medium': return 'blue';
    case 'Low': return 'gray';
  }
}

export function statusTone(status: TicketStatus): 'green' | 'amber' | 'red' | 'blue' | 'gray' {
  switch (status) {
    case 'Open': return 'blue';
    case 'In Progress': return 'amber';
    case 'Resolved': return 'green';
    case 'Closed': return 'gray';
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—';
  const total = Math.max(0, Math.round(minutes));
  if (total === 0) return '0m';
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function splitMinutes(minutes: number | null | undefined): { hours: string; mins: string } {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) {
    return { hours: '', mins: '' };
  }
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return {
    hours: h > 0 ? String(h) : '',
    mins: m > 0 ? String(m) : h === 0 ? '0' : '',
  };
}

export function combineHoursMinutes(hours: string, mins: string): number | null {
  const hTrim = hours.trim();
  const mTrim = mins.trim();
  if (!hTrim && !mTrim) return null;
  const h = hTrim ? Number(hTrim) : 0;
  const m = mTrim ? Number(mTrim) : 0;
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || m < 0) return null;
  return Math.round(h * 60 + m);
}

export function isTicketOverdue(dueDate: string | null | undefined, status: TicketStatus): boolean {
  if (!dueDate) return false;
  if (status === 'Resolved' || status === 'Closed') return false;
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  return dueDate < `${yyyy}-${mm}-${dd}`;
}

export function parseTags(tags: string | null | undefined): string[] {
  if (!tags) return [];
  return tags
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}
