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

export type TicketField = 'title' | 'description' | 'requester' | 'priority' | 'category' | 'resolution';
export type TicketDraft = Pick<Ticket, 'title' | 'description' | 'requester' | 'priority' | 'category'>;

export type TicketEvent = { readonly at: string } & (
  | { readonly kind: 'created' }
  | { readonly kind: 'status'; readonly from: Status; readonly to: Status; readonly resolution?: string }
  | { readonly kind: 'priority'; readonly from: Priority; readonly to: Priority }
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
  readonly history: readonly TicketEvent[];
}

export const limits = {
  title: { label: 'Тема', min: 5, max: 100 },
  description: { label: 'Описание', min: 10, max: 1500 },
  requester: { label: 'Заявитель', min: 2, max: 60 },
  resolution: { label: 'Решение', min: 10, max: 1000 },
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

export class TicketRegister {
  private tickets: Ticket[];

  constructor(tickets: readonly Ticket[]) {
    this.tickets = [...tickets];
  }

  list(): Ticket[] {
    return [...this.tickets];
  }

  create(input: TicketDraft, at = new Date().toISOString()): Ticket {
    const draft = validateDraft(input);
    const id = this.tickets.reduce((max, ticket) => Math.max(max, ticket.id), 0) + 1;
    if (!Number.isSafeInteger(id)) throw new Error('Исчерпаны номера обращений.');

    const ticket: Ticket = {
      ...draft, id, status: 'new', createdAt: at, history: [{ kind: 'created', at }],
    };
    this.tickets.push(ticket);
    return ticket;
  }

  changePriority(id: number, priority: Priority, at = new Date().toISOString()): Ticket {
    const ticket = this.find(id);
    if (ticket.status === 'closed') throw new Error('Закрытое обращение доступно только для просмотра.');
    if (!isPriority(priority)) throw new TicketValidationError('priority', 'Выберите приоритет.');
    if (priority === ticket.priority) return ticket;

    return this.replace({
      ...ticket, priority,
      history: [...ticket.history, { kind: 'priority', from: ticket.priority, to: priority, at }],
    });
  }

  changeStatus(id: number, status: Status, note?: unknown, at = new Date().toISOString()): Ticket {
    const ticket = this.find(id);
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

  private find(id: number): Ticket {
    const ticket = this.tickets.find((item) => item.id === id);
    if (!ticket) throw new Error('Обращение не найдено.');
    return ticket;
  }

  private replace(updated: Ticket): Ticket {
    this.tickets = this.tickets.map((ticket) => ticket.id === updated.id ? updated : ticket);
    return updated;
  }
}
