import { describe, expect, it } from 'vitest';
import { getTicketStatistics } from '../src/queries';
import type { Ticket } from '../src/tickets';

function createTicket(
  id: number,
  status: Ticket['status'],
  priority: Ticket['priority'] = 'normal',
  specialistId?: number
): Ticket {
  return {
    id,
    title: 'Тестовое обращение',
    description: 'Описание тестового обращения',
    requester: 'Тестовый пользователь',
    category: 'software',
    priority,
    status,
    specialistId,
    createdAt: '2026-12-09T10:00:00.000Z',
    history: [],
  };
}

describe('Статистика обращений', () => {
  it('корректно обрабатывает пустой журнал', () => {
    expect(
      getTicketStatistics([], new Set<number>())
    ).toEqual({
      total: 0,
      active: 0,
      urgent: 0,
      unassigned: 0,
      completed: 0,
      completionRate: 0,
    });
  });

  it('подсчитывает активные обращения', () => {
    const tickets = [
      createTicket(1, 'new'),
      createTicket(2, 'in-progress'),
      createTicket(3, 'resolved'),
      createTicket(4, 'closed'),
    ];

    const result = getTicketStatistics(
      tickets,
      new Set<number>()
    );

    expect(result.total).toBe(4);
    expect(result.active).toBe(2);
    expect(result.completed).toBe(2);
  });

  it('учитывает только активные критические обращения', () => {
    const tickets = [
      createTicket(1, 'new', 'urgent'),
      createTicket(2, 'in-progress', 'urgent'),
      createTicket(3, 'resolved', 'urgent'),
      createTicket(4, 'closed', 'urgent'),
      createTicket(5, 'new', 'high'),
    ];

    const result = getTicketStatistics(
      tickets,
      new Set<number>()
    );

    expect(result.urgent).toBe(2);
  });

  it('определяет активные заявки без действующего специалиста', () => {
    const tickets = [
      createTicket(1, 'new', 'normal', 1),
      createTicket(2, 'new'),
      createTicket(3, 'in-progress', 'normal', 3),
      createTicket(4, 'closed'),
    ];

    const result = getTicketStatistics(
      tickets,
      new Set([1, 2])
    );

    expect(result.unassigned).toBe(2);
  });

  it('рассчитывает процент решённых и закрытых обращений', () => {
    const tickets = [
      createTicket(1, 'new'),
      createTicket(2, 'resolved'),
      createTicket(3, 'closed'),
      createTicket(4, 'closed'),
    ];

    const result = getTicketStatistics(
      tickets,
      new Set<number>()
    );

    expect(result.completionRate).toBe(75);
  });

  it('округляет процент до целого числа', () => {
    const tickets = [
      createTicket(1, 'new'),
      createTicket(2, 'in-progress'),
      createTicket(3, 'resolved'),
    ];

    const result = getTicketStatistics(
      tickets,
      new Set<number>()
    );

    expect(result.completionRate).toBe(33);
  });

  it('возвращает 100 процентов при завершении всех обращений', () => {
    const tickets = [
      createTicket(1, 'resolved'),
      createTicket(2, 'closed'),
    ];

    const result = getTicketStatistics(
      tickets,
      new Set<number>()
    );

    expect(result.active).toBe(0);
    expect(result.completed).toBe(2);
    expect(result.completionRate).toBe(100);
  });

  it('пересчитывает статистику после изменения статуса', () => {
    const tickets = [
      createTicket(1, 'new'),
      createTicket(2, 'closed'),
    ];

    const before = getTicketStatistics(
      tickets,
      new Set<number>()
    );

    expect(before.active).toBe(1);
    expect(before.completionRate).toBe(50);

    const updatedTickets = tickets.map((ticket): Ticket =>
      ticket.id === 1
        ? { ...ticket, status: 'resolved' }
        : ticket
    );

    const after = getTicketStatistics(
      updatedTickets,
      new Set<number>()
    );

    expect(after.active).toBe(0);
    expect(after.completionRate).toBe(100);
    expect(tickets[0].status).toBe('new');
  });
});
