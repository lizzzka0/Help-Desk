import { parseTicketList, toDto } from './ticket-data';
import { maxTicketId, type Ticket } from './tickets';

type Operation = 'load' | 'save';
type UpdateTickets = (current: Ticket[], lastId: number) => Ticket[];
export const storageKey = 'help-desk.tickets.v1';

interface SavedJournal {
  tickets: Ticket[];
  lastId: number;
}

export interface TicketSource {
  load(): Promise<Ticket[]>;
  save(update: UpdateTickets): Promise<Ticket[]>;
}

export class LocalTicketSource implements TicketSource {
  private pendingFailure: Operation | undefined;

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'>, private readonly seedUrl: string, fail?: Operation) {
    this.pendingFailure = fail;
  }

  async load(): Promise<Ticket[]> {
    await this.wait('load');
    const saved = this.readSaved();
    if (saved !== undefined) return saved;
    const demo = await this.loadDemoTickets();
    return this.readSaved() ?? demo;
  }

  async save(update: UpdateTickets): Promise<Ticket[]> {
    await this.wait('save');
    let current = this.readJournal();
    if (current === undefined) {
      const demo = await this.loadDemoTickets();
      // Пока шла загрузка примеров, другая вкладка могла создать первую запись в хранилище.
      current = this.readJournal() ?? { tickets: demo, lastId: maxTicketId(demo) };
    }
    const updated = update(current.tickets, current.lastId);
    const lastId = Math.max(current.lastId, maxTicketId(updated));

    try {
      this.storage.setItem(storageKey, JSON.stringify({ tickets: updated.map(toDto), lastId }));
    } catch (error) {
      throw new Error('Браузер не смог сохранить обращения. Проверьте доступ к локальному хранилищу.', { cause: error });
    }
    return updated;
  }

  readSaved(): Ticket[] | undefined {
    return this.readJournal()?.tickets;
  }

  private readJournal(): SavedJournal | undefined {
    let saved: string | null;
    try {
      saved = this.storage.getItem(storageKey);
    } catch (error) {
      throw new Error('Браузер не предоставил доступ к локальному хранилищу.', { cause: error });
    }
    if (saved === null) return undefined;

    let raw: unknown;
    try {
      raw = JSON.parse(saved);
    } catch (error) {
      throw new Error('Сохранённый журнал повреждён. Не удалось прочитать JSON.', { cause: error });
    }
    // В прежних версиях журнал хранился как массив без отдельного счётчика номеров.
    if (Array.isArray(raw)) {
      const tickets = parseTicketList(raw);
      return { tickets, lastId: maxTicketId(tickets) };
    }
    if (typeof raw !== 'object' || raw === null || !('tickets' in raw) || !('lastId' in raw)) {
      throw new Error('Сохранённый журнал имеет неизвестный формат.');
    }
    const tickets = parseTicketList(raw.tickets);
    if (typeof raw.lastId !== 'number' || !Number.isSafeInteger(raw.lastId) || raw.lastId < maxTicketId(tickets)) {
      throw new Error('В сохранённом журнале повреждён счётчик номеров.');
    }
    return { tickets, lastId: raw.lastId };
  }

  private async loadDemoTickets(): Promise<Ticket[]> {
    const response = await fetch(this.seedUrl);
    if (!response.ok) throw new Error(`Не удалось получить примеры обращений (HTTP ${response.status}).`);
    const raw: unknown = await response.json();
    return parseTicketList(raw);
  }

  private async wait(operation: Operation): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve, 450));
    if (this.pendingFailure === operation) {
      this.pendingFailure = undefined;
      const action = operation === 'load' ? 'загрузить' : 'сохранить';
      throw new Error(`Учебный сбой источника: не удалось ${action} обращения. Повторите операцию.`);
    }
  }
}
