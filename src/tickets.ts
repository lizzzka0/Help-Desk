import { isSpecialistId } from './specialists';

export const statusLabels = {
  new: 'Новое',
  'in-progress': 'В работе',
  resolved: 'Решено',
  closed: 'Закрыто',
} as const;

export const priorityLabels = {
  low: 'Низкий',
  normal: 'Средний',
  high: 'Высокий',
  urgent: 'Критический',
} as const;

export const categoryLabels = {
  access: 'Доступы',
  hardware: 'Оборудование',
  software: 'Программы',
  network: 'Сеть',
  other: 'Другое',
} as const;

export type Status = keyof typeof statusLabels;
export type Priority = keyof typeof priorityLabels;
export type Category = keyof typeof categoryLabels;

export type TicketField = 'title' | 'description' | 'requester' | 'priority' | 'category' | 'resolution' | 'specialist' | 'reply';
export type TicketDraft = Pick<Ticket, 'title' | 'description' | 'requester' | 'priority' | 'category'>;

export type TicketEvent = { readonly at: string } & (
  | { readonly kind: 'created'; readonly specialistId?: number }
  | { readonly kind: 'status'; readonly from: Status; readonly to: Status; readonly resolution?: string }
  | { readonly kind: 'priority'; readonly from: Priority; readonly to: Priority }
  | { readonly kind: 'assignment'; readonly from?: number; readonly to: number }
  | { readonly kind: 'reply'; readonly author: string; readonly message: string }
);

export interface Ticket {
  readonly id: number;
  readonly title: string;
  readonly description: string;
  readonly requester: string;
  readonly priority: Priority;
  readonly category: Category;
  readonly status: Status;
  readonly createdAt: string;
  readonly specialistId?: number;
  readonly submittedFromPortal?: true;
  readonly history: readonly TicketEvent[];
}

export const limits = {
  title: { label: 'Тема', min: 5, max: 100 },
  description: { label: 'Описание', min: 10, max: 1500 },
  requester: { label: 'Заявитель', min: 2, max: 60 },
  resolution: { label: 'Решение', min: 10, max: 1000 },
  reply: { label: 'Ответ заявителю', min: 2, max: 1000 },
} as const;

export const transitions: Readonly<Record<Status, readonly Status[]>> = {
  new: ['in-progress'],
  'in-progress': ['resolved'],
  resolved: ['closed', 'in-progress'],
  closed: [],
};

function hasKey<T extends object>(labels: T, value: unknown): value is keyof T {
  return typeof value === 'string' && Object.hasOwn(labels, value);
}

export function isStatus(value: unknown): value is Status {
  return hasKey(statusLabels, value);
}

export function isPriority(value: unknown): value is Priority {
  return hasKey(priorityLabels, value);
}

export function isCategory(value: unknown): value is Category {
  return hasKey(categoryLabels, value);
}

export class TicketValidationError extends Error {
  constructor(readonly field: TicketField, message: string) {
    super(message);
  }
}

export function validateText(value: unknown, field: keyof typeof limits): string {
  const text = typeof value === 'string' ? value.trim() : '';
  const { label, min, max } = limits[field];
  if (text.length < min || text.length > max) {
    throw new TicketValidationError(field, `Поле «${label}» должно содержать от ${min} до ${max} символов.`);
  }
  return text;
}

export function validateDraft(input: Record<keyof TicketDraft, unknown>): TicketDraft {
  const title = validateText(input.title, 'title');
  const requester = validateText(input.requester, 'requester');
  if (!isCategory(input.category)) {
    throw new TicketValidationError('category', 'Выберите категорию.');
  }
  if (!isPriority(input.priority)) {
    throw new TicketValidationError('priority', 'Выберите приоритет.');
  }
  const description = validateText(input.description, 'description');

  return { title, requester, category: input.category, priority: input.priority, description };
}

export function ticketNumber(id: number): string {
  return `HD-${String(id).padStart(3, '0')}`;
}

export function maxTicketId(tickets: readonly Ticket[]): number {
  return tickets.reduce((max, ticket) => Math.max(max, ticket.id), 0);
}

export class TicketRegister {
  private tickets: Ticket[];
  private lastId: number;

  constructor(tickets: readonly Ticket[], lastId = 0) {
    this.tickets = [...tickets];
    this.lastId = Math.max(lastId, maxTicketId(tickets));
  }

  list(): Ticket[] {
    return [...this.tickets];
  }

  create(input: TicketDraft & Pick<Ticket, 'specialistId' | 'submittedFromPortal'>, at = new Date().toISOString()): Ticket {
    const draft = validateDraft(input);
    const { specialistId, submittedFromPortal } = input;
    if ((submittedFromPortal || specialistId !== undefined) && !isSpecialistId(specialistId)) {
      throw new TicketValidationError('specialist', 'Выберите специалиста.');
    }
    const id = this.lastId + 1;
    if (!Number.isSafeInteger(id)) throw new Error('Исчерпаны номера обращений.');

    const ticket: Ticket = {
      ...draft, id, status: 'new', createdAt: at, specialistId, submittedFromPortal,
      history: [{ kind: 'created', at, specialistId }],
    };
    this.tickets.push(ticket);
    this.lastId = id;
    return ticket;
  }

  remove(id: number): Ticket {
    const ticket = this.get(id);
    this.tickets = this.tickets.filter((item) => item.id !== id);
    return ticket;
  }

  changePriority(id: number, priority: Priority, at = new Date().toISOString()): Ticket {
    const ticket = this.get(id);
    if (ticket.status === 'closed') throw new Error('Закрытое обращение доступно только для просмотра.');
    if (!isPriority(priority)) throw new TicketValidationError('priority', 'Выберите приоритет.');
    if (priority === ticket.priority) return ticket;

    return this.replace({
      ...ticket, priority,
      history: [...ticket.history, { kind: 'priority', from: ticket.priority, to: priority, at }],
    });
  }

  changeStatus(id: number, status: Status, note?: unknown, at = new Date().toISOString()): Ticket {
    const ticket = this.get(id);
    if (!transitions[ticket.status].includes(status)) {
      throw new Error('Этот переход для текущего статуса недоступен. Обновите страницу и проверьте обращение.');
    }

    // Статус «Решено» всегда сопровождается записью с решением в истории.
    const resolution = status === 'resolved' ? validateText(note, 'resolution') : undefined;
    return this.replace({
      ...ticket, status,
      history: [...ticket.history, { kind: 'status', from: ticket.status, to: status, at, resolution }],
    });
  }

  assign(id: number, specialistId: number, at = new Date().toISOString()): Ticket {
    const ticket = this.get(id);
    if (ticket.status === 'closed') throw new Error('Закрытое обращение доступно только для просмотра.');
    if (!isSpecialistId(specialistId)) throw new TicketValidationError('specialist', 'Выберите специалиста.');
    if (ticket.specialistId === specialistId) return ticket;
    return this.replace({
      ...ticket, specialistId,
      history: [...ticket.history, { kind: 'assignment', from: ticket.specialistId, to: specialistId, at }],
    });
  }

  reply(id: number, input: unknown, author: string, at = new Date().toISOString()): Ticket {
    const ticket = this.get(id);
    if (ticket.status === 'closed') throw new Error('Закрытое обращение доступно только для просмотра.');
    const message = validateText(input, 'reply');
    return this.replace({
      ...ticket, history: [...ticket.history, { kind: 'reply', author: validateText(author, 'requester'), message, at }],
    });
  }

  get(id: number): Ticket {
    const ticket = this.tickets.find((item) => item.id === id);
    if (!ticket) throw new Error('Обращение не найдено.');
    return ticket;
  }

  private replace(updated: Ticket): Ticket {
    this.tickets = this.tickets.map((ticket) => ticket.id === updated.id ? updated : ticket);
    return updated;
  }
}
