import { parseTicketList, toDto } from './ticket-data';
import type { Ticket } from './tickets';

type Operation = 'load' | 'save';
type UpdateTickets = (current: Ticket[]) => Ticket[];
export const storageKey = 'help-desk.tickets.v1';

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
    let current = this.readSaved();
    if (current === undefined) {
      const demo = await this.loadDemoTickets();
      // Пока шла загрузка примеров, другая вкладка могла создать первую запись в хранилище.
      current = this.readSaved() ?? demo;
    }
    const updated = update(current);

    try {
      this.storage.setItem(storageKey, JSON.stringify(updated.map(toDto)));
    } catch (error) {
      throw new Error('Браузер не смог сохранить обращения. Проверьте доступ к локальному хранилищу.', { cause: error });
    }
    return updated;
  }

  readSaved(): Ticket[] | undefined {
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
    return parseTicketList(raw);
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
