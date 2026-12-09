import { describe, expect, it } from 'vitest';
import { countBySpecialist, countByStatus, selectTickets } from '../src/queries';
import { parseTicketList, toDto } from '../src/ticket-data';
import { TicketRegister, TicketValidationError, type TicketDraft } from '../src/tickets';

const draft: TicketDraft = {
  title: 'Не подключается проектор',
  requester: 'Анна Сергеева',
  category: 'hardware',
  description: 'Проектор не видит сигнал от ноутбука.',
  priority: 'normal',
};

const date = '2026-12-09T07:45:00.000Z';

describe('Журнал обращений', () => {
  it('присваивает уникальные номера, новый статус и обрезает внешние пробелы', () => {
    const register = new TicketRegister([]);
    const first = register.create({ ...draft, title: ` ${draft.title} ` }, date);
    const second = register.create(draft, date);

    expect(first).toMatchObject({
      id: 1,
      title: draft.title,
      status: 'new',
      createdAt: date,
    });

    expect(second.id).toBe(2);
  });

  it('отклоняет пустые и слишком длинные поля, не меняя журнал', () => {
    const register = new TicketRegister([]);

    expect(() =>
      register.create({ ...draft, description: '   ' })
    ).toThrow(TicketValidationError);

    expect(() =>
      register.create({ ...draft, title: 'а'.repeat(101) })
    ).toThrow(TicketValidationError);

    expect(register.list()).toEqual([]);
  });

  it('разрешает закрытие только после решения и блокирует правки после закрытия', () => {
    const register = new TicketRegister([]);
    const { id } = register.create(draft, date);

    expect(() =>
      register.changeStatus(id, 'closed')
    ).toThrow(TicketValidationError);

    register.changePriority(id, 'urgent', date);
    register.changeStatus(id, 'in-progress', undefined, date);

    expect(() =>
      register.changeStatus(id, 'resolved', ' коротко ')
    ).toThrow(TicketValidationError);

    expect(register.list()[0].status).toBe('in-progress');

    register.changeStatus(
      id,
      'resolved',
      '  Заменили кабель HDMI.  ',
      date
    );

    const closed = register.changeStatus(id, 'closed', undefined, date);

    expect(closed.status).toBe('closed');
    expect(closed.history).toHaveLength(5);

    expect(closed.history[3]).toMatchObject({
      kind: 'status',
      resolution: 'Заменили кабель HDMI.',
    });

    expect(() =>
      register.changePriority(id, 'low')
    ).toThrow('Закрытое обращение');

    expect(
      register.changeStatus(id, 'in-progress').status
    ).toBe('in-progress');
  });

  it('после возврата в работу требует новое решение', () => {
    const register = new TicketRegister([]);
    const { id } = register.create(draft, date);

    register.changeStatus(id, 'in-progress');

    register.changeStatus(
      id,
      'resolved',
      'Проверили подключение.'
    );

    register.changeStatus(id, 'in-progress');

    expect(() =>
      register.changeStatus(id, 'resolved')
    ).toThrow(TicketValidationError);

    expect(() =>
      register.changeStatus(id, 'closed')
    ).toThrow(TicketValidationError);

    expect(register.list()[0].history).toHaveLength(4);
  });

  it('разрешает прямое закрытие с решением и возобновление заявки', () => {
    const register = new TicketRegister([]);
    const { id } = register.create(draft, date);

    const closed = register.changeStatus(
      id,
      'closed',
      'Обновили настройки проектора.',
      date
    );

    expect(closed.history[1]).toMatchObject({
      kind: 'status',
      from: 'new',
      to: 'closed',
      resolution: 'Обновили настройки проектора.',
    });

    const closing = {
      ...closed.history[1],
      resolution: undefined,
    };

    expect(() =>
      parseTicketList([
        {
          ...toDto(closed),
          history: [closed.history[0], closing],
        },
      ])
    ).toThrow('запись 1');

    const reopened = register.changeStatus(
      id,
      'in-progress',
      undefined,
      date
    );

    expect(reopened.status).toBe('in-progress');

    expect(
      register.changeStatus(id, 'in-progress')
    ).toBe(reopened);

    expect(() =>
      register.changeStatus(id, 'closed')
    ).toThrow(TicketValidationError);

    const resolved = register.changeStatus(
      id,
      'resolved',
      'Повторно проверили подключение.',
      date
    );

    expect(parseTicketList([toDto(resolved)])).toEqual([resolved]);
  });

  it('запрещает недопустимые переходы между статусами', () => {
    const register = new TicketRegister([]);
    const { id } = register.create(draft, date);

    register.changeStatus(id, 'in-progress', undefined, date);

    expect(() =>
      register.changeStatus(id, 'new')
    ).toThrow('Недопустимый переход между статусами.');

    expect(register.get(id).status).toBe('in-progress');
    expect(register.get(id).history).toHaveLength(2);

    register.changeStatus(
      id,
      'resolved',
      'Проверили работу оборудования.',
      date
    );

    expect(() =>
      register.changeStatus(id, 'new')
    ).toThrow('Недопустимый переход между статусами.');

    expect(register.get(id).status).toBe('resolved');
    expect(register.get(id).history).toHaveLength(3);

    register.changeStatus(id, 'closed', undefined, date);

    expect(() =>
      register.changeStatus(id, 'new')
    ).toThrow('Недопустимый переход между статусами.');

    expect(() =>
      register.changeStatus(id, 'resolved', 'Повторная проверка.')
    ).toThrow('Недопустимый переход между статусами.');

    expect(register.get(id).status).toBe('closed');
    expect(register.get(id).history).toHaveLength(4);

    const reopened = register.changeStatus(
      id,
      'in-progress',
      undefined,
      date
    );

    expect(reopened.status).toBe('in-progress');
    expect(reopened.history).toHaveLength(5);
  });

  it('записывает выбор специалиста, переназначение и ответ в историю портальной заявки', () => {
    const register = new TicketRegister([]);

    expect(() =>
      register.create({ ...draft, submittedFromPortal: true })
    ).toThrow('Выберите специалиста');

    const created = register.create(
      {
        ...draft,
        specialistId: 1,
        submittedFromPortal: true,
      },
      date
    );

    register.assign(created.id, 2, date);

    expect(() =>
      register.reply(created.id, '   ', 'Михаил', date)
    ).toThrow(TicketValidationError);

    const replied = register.reply(
      created.id,
      '  Проверяем подключение.  ',
      'Михаил',
      date
    );

    expect(replied).toMatchObject({
      specialistId: 2,
      submittedFromPortal: true,
      status: 'new',
    });

    expect(replied.history).toEqual([
      { kind: 'created', specialistId: 1, at: date },
      { kind: 'assignment', from: 1, to: 2, at: date },
      {
        kind: 'reply',
        author: 'Михаил',
        message: 'Проверяем подключение.',
        at: date,
      },
    ]);

    expect(parseTicketList([toDto(replied)])).toEqual([replied]);

    expect(() =>
      parseTicketList([{ ...toDto(replied), specialistId: 1 }])
    ).toThrow('запись 1');

    const filters = {
      query: '',
      status: 'all',
      priority: 'all',
      sort: 'newest',
    } as const;

    expect(
      selectTickets([replied], { ...filters, specialist: 1 })
    ).toEqual([]);

    expect(
      selectTickets([replied], { ...filters, specialist: 2 })
    ).toEqual([replied]);

    expect(
      selectTickets(
        [replied],
        { ...filters, specialist: 'unassigned' },
        new Set([1])
      )
    ).toEqual([replied]);

    expect(
      selectTickets(
        [replied],
        { ...filters, specialist: 'unassigned' },
        new Set([1, 2])
      )
    ).toEqual([]);
  });

  it('читает старую запись без специалиста и позволяет назначить её в очереди', () => {
    const old = {
      ...draft,
      id: 1,
      status: 'new',
      created_at: date,
      history: [{ kind: 'created', at: date }],
    };

    const register = new TicketRegister(parseTicketList([old]));

    expect(register.get(1).submittedFromPortal).toBeUndefined();
    expect(register.assign(1, 1, date).specialistId).toBe(1);

    register.changeStatus(1, 'in-progress');

    register.changeStatus(
      1,
      'resolved',
      'Восстановили подключение.'
    );

    register.changeStatus(1, 'closed');

    expect(() =>
      register.reply(1, 'Уже закрыто', 'Анна')
    ).toThrow('Закрытое');

    expect(() =>
      register.assign(1, 2)
    ).toThrow('Закрытое');
  });

  it('сохраняет переписку обеих сторон и ограничивает ответы заявителя его открытыми заявками', () => {
    const register = new TicketRegister([]);

    const ticket = register.create(
      {
        ...draft,
        specialistId: 1,
        submittedFromPortal: true,
      },
      date
    );

    const legacy = register.create(draft, date);

    expect(() =>
      register.requesterReply(legacy.id, 'Уточняю детали.')
    ).toThrow('Мои обращения');

    expect(() =>
      register.requesterReply(ticket.id, '   ')
    ).toThrow(TicketValidationError);

    register.reply(
      ticket.id,
      'Какой кабель подключён?',
      'Анна',
      date
    );

    const replied = register.requesterReply(
      ticket.id,
      '  Подключён HDMI.  ',
      date
    );

    expect(replied.history.slice(1)).toEqual([
      {
        kind: 'reply',
        author: 'Анна',
        message: 'Какой кабель подключён?',
        at: date,
      },
      {
        kind: 'requester-reply',
        author: draft.requester,
        message: 'Подключён HDMI.',
        at: date,
      },
    ]);

    expect(parseTicketList([toDto(replied)])).toEqual([replied]);

    register.changeStatus(
      ticket.id,
      'closed',
      'Заменили повреждённый кабель.'
    );

    expect(() =>
      register.requesterReply(ticket.id, 'Проверю на месте.')
    ).toThrow('Закрытое');
  });

  it('вычисляет активные и все заявки по текущим назначениям', () => {
    const register = new TicketRegister([]);

    register.create({ ...draft, specialistId: 1 }, date);

    const reassigned = register.create(
      { ...draft, specialistId: 1 },
      date
    );

    const resolved = register.create(
      { ...draft, specialistId: 1 },
      date
    );

    const closed = register.create(
      { ...draft, specialistId: 2 },
      date
    );

    register.create(draft, date);

    register.assign(reassigned.id, 2);
    register.changeStatus(reassigned.id, 'in-progress');

    register.changeStatus(
      resolved.id,
      'resolved',
      'Проверили соединение.'
    );

    register.changeStatus(
      closed.id,
      'closed',
      'Настроили изображение.'
    );

    expect(countBySpecialist(register.list())).toEqual(
      new Map([
        [1, { active: 1, total: 2 }],
        [2, { active: 1, total: 2 }],
      ])
    );

    register.remove(closed.id);

    expect(countBySpecialist(register.list()).get(2)).toEqual({
      active: 1,
      total: 1,
    });
  });

  it('объединяет фильтры и сортирует результат без изменения исходного массива', () => {
    const register = new TicketRegister([]);

    register.create(draft, date);
    register.create({ ...draft, priority: 'urgent' }, date);
    register.create({ ...draft, priority: 'low' }, date);

    register.changeStatus(3, 'in-progress');

    const tickets = register.list();

    expect(
      selectTickets(tickets, {
        query: 'анна проектор',
        status: 'new',
        priority: 'all',
        sort: 'priority',
      }).map((item) => item.id)
    ).toEqual([2, 1]);

    expect(
      selectTickets(tickets, {
        query: 'hd-003',
        status: 'in-progress',
        priority: 'low',
        sort: 'oldest',
      }).map((item) => item.id)
    ).toEqual([3]);

    expect(tickets.map((item) => item.id)).toEqual([1, 2, 3]);

    expect(countByStatus(tickets)).toEqual({
      new: 2,
      'in-progress': 1,
      resolved: 0,
      closed: 0,
    });
  });
});

describe('Проверка данных источника', () => {
  it('восстанавливает карточку с историей из DTO', () => {
    const register = new TicketRegister([]);

    register.create(draft, date);
    register.changeStatus(1, 'in-progress', undefined, date);

    const resolved = register.changeStatus(
      1,
      'resolved',
      'Проверили проектор.',
      date
    );

    expect(parseTicketList([toDto(resolved)])).toEqual([resolved]);
  });

  it('отклоняет недопустимый статус, дубликат и закрытие без истории решения', () => {
    const dto = toDto(
      new TicketRegister([]).create(draft, date)
    );

    expect(() =>
      parseTicketList({})
    ).toThrow('формат журнала');

    expect(() =>
      parseTicketList([{ ...dto, status: 'unknown' }])
    ).toThrow('запись 1');

    expect(() =>
      parseTicketList([dto, dto])
    ).toThrow('запись 2');

    expect(() =>
      parseTicketList([{ ...dto, status: 'closed' }])
    ).toThrow('запись 1');
  });
});
