import { isPriority, isStatus, requiresResolution, validateDraft, validateText, type Priority, type Status, type Ticket, type TicketEvent } from './tickets';
import { isSpecialistId } from './specialists';

type TicketDto = Omit<Ticket, 'createdAt'> & { created_at: string };

export function toDto({ createdAt, ...ticket }: Ticket): TicketDto {
  return { ...ticket, created_at: createdAt };
}

function assertRecord(value: unknown): asserts value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Ожидался объект.');
  }
}

function parseDate(value: unknown): string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    throw new Error('Некорректная дата.');
  }
  return new Date(value).toISOString();
}

function parseEvent(value: unknown): TicketEvent {
  assertRecord(value);
  const at = parseDate(value.at);
  const { kind, from, to } = value;

  if (kind === 'created' && (value.specialistId === undefined || isSpecialistId(value.specialistId))) {
    return { kind, at, specialistId: value.specialistId };
  }
  if (kind === 'assignment' && (from === undefined || isSpecialistId(from)) && isSpecialistId(to) && from !== to) {
    return { kind, at, from, to };
  }
  if (kind === 'reply' || kind === 'requester-reply') {
    return { kind, at, author: validateText(value.author, 'requester'), message: validateText(value.message, 'reply') };
  }
  if (kind === 'priority' && isPriority(from) && isPriority(to) && from !== to) {
    return { kind, at, from, to };
  }
  if (kind === 'status' && isStatus(from) && isStatus(to) && from !== to) {
    const resolution = requiresResolution(from, to) ? validateText(value.resolution, 'resolution') : undefined;
    return { kind, at, from, to, resolution };
  }
  throw new Error('Некорректная запись в истории.');
}

function checkHistory(ticket: Ticket): void {
  const [creation, ...changes] = ticket.history;
  if (creation?.kind !== 'created' || creation.at !== ticket.createdAt) {
    throw new Error('В истории нет записи о регистрации.');
  }

  let status: Status = 'new';
  let priority: Priority | undefined;
  let specialistId = creation.specialistId;
  if (ticket.submittedFromPortal && specialistId === undefined) throw new Error('Специалист не выбран.');
  for (const event of changes) {
    if (event.kind === 'status') {
      if (event.from !== status) throw new Error('Нарушен порядок статусов в истории.');
      status = event.to;
      continue;
    }
    if (status === 'closed' || event.kind === 'created') throw new Error('История обращения повреждена.');
    if (event.kind === 'priority') {
      if (priority && event.from !== priority) throw new Error('Нарушен порядок приоритетов в истории.');
      priority = event.to;
    } else if (event.kind === 'assignment') {
      if (specialistId !== event.from) throw new Error('Нарушен порядок назначений в истории.');
      specialistId = event.to;
    } else if (event.kind === 'requester-reply' && (!ticket.submittedFromPortal || event.author !== ticket.requester)) {
      throw new Error('Ответ заявителя расходится с данными заявки.');
    }
  }

  if (status !== ticket.status || specialistId !== ticket.specialistId || (priority && priority !== ticket.priority)) {
    throw new Error('Карточка расходится с историей обращения.');
  }
}

function fromDto(value: unknown): Ticket {
  assertRecord(value);
  const { id, status, history, specialistId, submittedFromPortal } = value;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 || !isStatus(status) || !Array.isArray(history)) {
    throw new Error('Некорректный номер, статус или история.');
  }
  if ((specialistId !== undefined && !isSpecialistId(specialistId)) ||
      (submittedFromPortal !== undefined && submittedFromPortal !== true)) {
    throw new Error('Некорректный специалист или источник обращения.');
  }
  const ticket: Ticket = {
    ...validateDraft({
      title: value.title, requester: value.requester, category: value.category,
      priority: value.priority, description: value.description,
    }),
    id, status, specialistId, submittedFromPortal, createdAt: parseDate(value.created_at), history: history.map(parseEvent),
  };
  checkHistory(ticket);
  return ticket;
}

export function parseTicketList(value: unknown): Ticket[] {
  if (!Array.isArray(value)) throw new Error('Источник вернул неверный формат журнала обращений.');

  const ids = new Set<number>();
  return value.map((item: unknown, index) => {
    try {
      const ticket = fromDto(item);
      if (ids.has(ticket.id)) throw new Error('Повторяющийся номер.');
      ids.add(ticket.id);
      return ticket;
    } catch (error) {
      throw new Error(`Некорректные данные журнала, запись ${index + 1}.`, { cause: error });
    }
  });
}
