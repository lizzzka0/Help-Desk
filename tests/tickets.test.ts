import { describe, expect, it } from 'vitest';
import { countByStatus, selectTickets } from '../src/queries';
import { parseTicketList, toDto } from '../src/ticket-data';
import { TicketRegister, TicketValidationError, type TicketDraft } from '../src/tickets';

const draft: TicketDraft = {
  title: 'Не подключается проектор', requester: 'Анна Сергеева', category: 'hardware',
  description: 'Проектор не видит сигнал от ноутбука.', priority: 'normal',
};
const date = '2026-12-09T07:45:00.000Z';

describe('Журнал обращений', () => {
  it('присваивает уникальные номера, новый статус и обрезает внешние пробелы', () => {
    const register = new TicketRegister([]);
    const first = register.create({ ...draft, title: ` ${draft.title} ` }, date);
    const second = register.create(draft, date);

    expect(first).toMatchObject({ id: 1, title: draft.title, status: 'new', createdAt: date });
    expect(second.id).toBe(2);
  });

  it('отклоняет пустые и слишком длинные поля, не меняя журнал', () => {
    const register = new TicketRegister([]);
    expect(() => register.create({ ...draft, description: '   ' })).toThrow(TicketValidationError);
    expect(() => register.create({ ...draft, title: 'а'.repeat(101) })).toThrow(TicketValidationError);
    expect(register.list()).toEqual([]);
  });

  it('разрешает закрытие только после решения и блокирует правки после закрытия', () => {
    const register = new TicketRegister([]);
    const { id } = register.create(draft, date);
    expect(() => register.changeStatus(id, 'closed')).toThrow('переход');
    register.changePriority(id, 'urgent', date);
    register.changeStatus(id, 'in-progress', undefined, date);
    expect(() => register.changeStatus(id, 'resolved', ' коротко ')).toThrow(TicketValidationError);
    expect(register.list()[0].status).toBe('in-progress');

    register.changeStatus(id, 'resolved', '  Заменили кабель HDMI.  ', date);
    const closed = register.changeStatus(id, 'closed', undefined, date);
    expect(closed.status).toBe('closed');
    expect(closed.history).toHaveLength(5);
    expect(closed.history[3]).toMatchObject({ kind: 'status', resolution: 'Заменили кабель HDMI.' });
    expect(() => register.changePriority(id, 'low')).toThrow('Закрытое обращение');
    expect(() => register.changeStatus(id, 'in-progress')).toThrow('переход');
  });

  it('после возврата в работу требует новое решение', () => {
    const register = new TicketRegister([]);
    const { id } = register.create(draft, date);
    register.changeStatus(id, 'in-progress');
    register.changeStatus(id, 'resolved', 'Проверили подключение.');
    register.changeStatus(id, 'in-progress');

    expect(() => register.changeStatus(id, 'resolved')).toThrow(TicketValidationError);
    expect(() => register.changeStatus(id, 'closed')).toThrow('переход');
    expect(register.list()[0].history).toHaveLength(4);
  });

  it('объединяет фильтры и сортирует результат без изменения исходного массива', () => {
    const register = new TicketRegister([]);
    register.create(draft, date);
    register.create({ ...draft, priority: 'urgent' }, date);
    register.create({ ...draft, priority: 'low' }, date);
    register.changeStatus(3, 'in-progress');
    const tickets = register.list();

    expect(selectTickets(tickets, { query: 'анна проектор', status: 'new', priority: 'all', sort: 'priority' }).map((item) => item.id)).toEqual([2, 1]);
    expect(selectTickets(tickets, { query: 'hd-003', status: 'in-progress', priority: 'low', sort: 'oldest' }).map((item) => item.id)).toEqual([3]);
    expect(tickets.map((item) => item.id)).toEqual([1, 2, 3]);
    expect(countByStatus(tickets)).toEqual({ new: 2, 'in-progress': 1, resolved: 0, closed: 0 });
  });
});

describe('Проверка данных источника', () => {
  it('восстанавливает карточку с историей из DTO', () => {
    const register = new TicketRegister([]);
    register.create(draft, date);
    register.changeStatus(1, 'in-progress', undefined, date);
    const resolved = register.changeStatus(1, 'resolved', 'Проверили проектор.', date);
    expect(parseTicketList([toDto(resolved)])).toEqual([resolved]);
  });

  it('отклоняет недопустимый статус, дубликат и закрытие без истории решения', () => {
    const dto = toDto(new TicketRegister([]).create(draft, date));
    expect(() => parseTicketList({})).toThrow('формат журнала');
    expect(() => parseTicketList([{ ...dto, status: 'unknown' }])).toThrow('запись 1');
    expect(() => parseTicketList([dto, dto])).toThrow('запись 2');
    expect(() => parseTicketList([{ ...dto, status: 'closed' }])).toThrow('запись 1');
  });
});
