import { categoryLabels, ticketNumber, type Priority, type Status, type Ticket } from './tickets';

const priorityOrder: Record<Priority, number> = { low: 1, normal: 2, high: 3, urgent: 4 };

export interface TicketFilters {
  query: string;
  status: Status | 'all';
  priority: Priority | 'all';
  specialist?: number | 'unassigned';
  sort: 'newest' | 'oldest' | 'priority';
}

export function selectTickets(tickets: readonly Ticket[], filters: TicketFilters, activeSpecialistIds?: ReadonlySet<number>): Ticket[] {
  const words = filters.query.trim().toLocaleLowerCase('ru').split(/\s+/).filter(Boolean);

  return tickets.filter((ticket) => {
    if (filters.status !== 'all' && ticket.status !== filters.status) return false;
    if (filters.priority !== 'all' && ticket.priority !== filters.priority) return false;
    if (filters.specialist === 'unassigned' && ticket.specialistId !== undefined &&
        (activeSpecialistIds?.has(ticket.specialistId) ?? true)) return false;
    if (typeof filters.specialist === 'number' && ticket.specialistId !== filters.specialist) return false;

    const searchable = [ticketNumber(ticket.id), ticket.title, ticket.requester, categoryLabels[ticket.category]]
      .join(' ').toLocaleLowerCase('ru');
    return words.every((word) => searchable.includes(word));
  }).sort((a, b) => {
    const newest = Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id;
    if (filters.sort === 'oldest') return -newest;
    if (filters.sort === 'priority') return priorityOrder[b.priority] - priorityOrder[a.priority] || newest;
    return newest;
  });
}

export function countByStatus(tickets: readonly Ticket[]): Record<Status, number> {
  const counts = { new: 0, 'in-progress': 0, resolved: 0, closed: 0 };
  for (const ticket of tickets) counts[ticket.status] += 1;
  return counts;
}

export interface SpecialistWorkload {
  active: number;
  total: number;
}

export function countBySpecialist(tickets: readonly Ticket[]): Map<number, SpecialistWorkload> {
  const workload = new Map<number, SpecialistWorkload>();
  for (const { specialistId, status } of tickets) {
    if (specialistId === undefined) continue;
    const counts = workload.get(specialistId) ?? { active: 0, total: 0 };
    counts.total += 1;
    if (status === 'new' || status === 'in-progress') counts.active += 1;
    workload.set(specialistId, counts);
  }
  return workload;
}
