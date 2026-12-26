import { prisma } from '../db/index.js';
import { id, nowIso } from '../lib/ids.js';

export const TICKET_CATEGORIES = ['Bug', 'Technical Issue', 'Billing', 'Feature Request', 'General'] as const;
export const TICKET_PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'] as const;
export const TICKET_STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed'] as const;

export type TicketCategory = (typeof TICKET_CATEGORIES)[number];
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export function isAdminRole(role: string | undefined | null): boolean {
  return role === 'admin' || role === 'owner';
}

export function formatTicketNumber(seq: number): string {
  return `TKT-${String(seq).padStart(4, '0')}`;
}

export async function nextTicketSeq(tenantId: string): Promise<number> {
  const row = await prisma.ticket.findFirst({
    where: { tenantId },
    orderBy: { seq: 'desc' },
    select: { seq: true },
  });
  return (row?.seq ?? 1000) + 1;
}

export async function createTicketWithRetry(input: {
  tenantId: string;
  userId: string;
  createdByName: string;
  createdByEmail: string;
  subject: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  pageUrl?: string | null;
  estimatedMinutes?: number | null;
  completionMinutes?: number | null;
  dueDate?: string | null;
  tags?: string | null;
}) {
  const now = nowIso();
  // Retry on unique collision (tenantId,ticketNumber) in case of concurrent creates.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const seq = (await nextTicketSeq(input.tenantId)) + attempt;
    const ticketNumber = formatTicketNumber(seq);
    try {
      return await prisma.ticket.create({
        data: {
          id: id('tkt'),
          tenantId: input.tenantId,
          ticketNumber,
          seq,
          userId: input.userId,
          createdByName: input.createdByName,
          createdByEmail: input.createdByEmail,
          subject: input.subject,
          description: input.description,
          category: input.category,
          priority: input.priority,
          status: 'Open',
          pageUrl: input.pageUrl || null,
          estimatedMinutes: input.estimatedMinutes ?? null,
          completionMinutes: input.completionMinutes ?? null,
          dueDate: input.dueDate || null,
          tags: input.tags || null,
          createdAt: now,
          updatedAt: now,
        },
      });
    } catch (err: any) {
      // Prisma unique constraint violation
      if (err?.code === 'P2002' && attempt < 4) continue;
      throw err;
    }
  }
  throw new Error('Could not generate a unique ticket number');
}
