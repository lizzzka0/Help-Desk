import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runAsync, type AsyncState } from '../src/async-state';
import { LocalTicketSource, storageKey } from '../src/source';
import { toDto } from '../src/ticket-data';
import { TicketRegister, type Ticket } from '../src/tickets';

const demo = new TicketRegister([]).create({
  title: 'Не открывается рабочий сайт', requester: 'Марина Титова',
  description: 'Браузер сообщает, что сервер недоступен.', category: 'network', priority: 'normal',
});

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

describe('Асинхронный источник', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([toDto(demo)])));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('публикует ожидание и ошибку, после повтора возвращает результат', async () => {
    const source = new LocalTicketSource(memoryStorage(), '/demo.json', 'load');
    const states: AsyncState<Ticket[]>[] = [];
    const first = runAsync(() => source.load(), (state) => states.push(state));
    expect(states).toEqual([{ status: 'loading' }]);
    await vi.runAllTimersAsync();
    await first;
    expect(states[1]).toMatchObject({ status: 'error', message: expect.stringContaining('Учебный сбой') });

    const second = runAsync(() => source.load(), (state) => states.push(state));
    await vi.runAllTimersAsync();
    await second;
    expect(states.slice(2)).toEqual([{ status: 'loading' }, { status: 'success', data: [demo] }]);
  });

  it('после сбоя записи сохраняет с повторной попытки и восстанавливает данные в новом экземпляре', async () => {
    const storage = memoryStorage();
    const source = new LocalTicketSource(storage, '/demo.json', 'save');
    const update = (current: Ticket[]) => {
      const register = new TicketRegister(current);
      register.changePriority(demo.id, 'high');
      return register.list();
    };

    const failed = expect(source.save(update)).rejects.toThrow('Учебный сбой');
    await vi.runAllTimersAsync();
    await failed;
    expect(storage.getItem(storageKey)).toBeNull();

    const saving = source.save(update);
    await vi.runAllTimersAsync();
    const saved = await saving;
    const reloaded = new LocalTicketSource(storage, '/demo.json').load();
    await vi.runAllTimersAsync();
    expect(await reloaded).toEqual(saved);
    expect(saved[0].priority).toBe('high');
  });

  it('сообщает о повреждённом хранилище и сохраняет содержимое для восстановления', async () => {
    const storage = memoryStorage();
    storage.setItem(storageKey, '{invalid json');
    const source = new LocalTicketSource(storage, '/demo.json');
    const failed = expect(source.load()).rejects.toThrow('Сохранённый журнал повреждён');
    await vi.runAllTimersAsync();
    await failed;
    expect(storage.getItem(storageKey)).toBe('{invalid json');
  });

  it('удаляет запись из старого журнала и не переиспользует её номер после перезагрузки', async () => {
    const storage = memoryStorage();
    storage.setItem(storageKey, JSON.stringify([toDto(demo)]));
    const source = new LocalTicketSource(storage, '/demo.json');

    const deleting = source.save((current, lastId) => {
      const register = new TicketRegister(current, lastId);
      expect(register.remove(demo.id)).toEqual(demo);
      expect(() => register.remove(demo.id)).toThrow('Обращение не найдено');
      return register.list();
    });
    await vi.runAllTimersAsync();
    expect(await deleting).toEqual([]);

    const reloaded = new LocalTicketSource(storage, '/demo.json');
    const loading = reloaded.load();
    await vi.runAllTimersAsync();
    expect(await loading).toEqual([]);
    const creating = reloaded.save((current, lastId) => {
      const register = new TicketRegister(current, lastId);
      register.create(demo);
      return register.list();
    });
    await vi.runAllTimersAsync();
    expect((await creating).map((ticket) => ticket.id)).toEqual([demo.id + 1]);
  });
});
