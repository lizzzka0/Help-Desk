import {
  allowedTransitions,
  canChangeStatus,
  categoryLabels,
  isStatus,
  limits,
  priorityLabels,
  requiresResolution,
  statusLabels,
  ticketNumber,
  type Priority,
  type Status,
  type Ticket,
  type TicketEvent,
} from './tickets';

import type { Specialist, SpecialistDirectoryData } from './specialists';

const shortDate = new Intl.DateTimeFormat('ru', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const fullDate = new Intl.DateTimeFormat('ru', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  className?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);

  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;

  return node;
}

export function fillOptions(
  select: HTMLSelectElement,
  labels: Readonly<Record<string, string>>
): void {
  for (const [value, label] of Object.entries(labels)) {
    select.add(new Option(label, value));
  }
}

export function fillSpecialistOptions(
  select: HTMLSelectElement,
  specialists: readonly Specialist[],
  fixedOptions = 1
): void {
  select.options.length = fixedOptions;

  for (const { id, name, specialty } of specialists) {
    select.add(new Option(`${name} · ${specialty}`, String(id)));
  }
}

function specialistName(
  directory: SpecialistDirectoryData,
  id?: number
): string {
  if (id === undefined) return 'Без назначения';

  const active = directory.active.find((item) => item.id === id);

  if (active) return active.name;

  const removed = directory.removed.find((item) => item.id === id);

  return removed
    ? `${removed.name} (карточка удалена)`
    : `Специалист ${id}`;
}

function badge(status: Status): HTMLElement {
  const node = element('span', statusLabels[status], 'status-badge');
  node.dataset.status = status;

  return node;
}

function priorityMark(priority: Priority): HTMLElement {
  const node = element('span', priorityLabels[priority], 'priority');
  node.dataset.priority = priority;

  return node;
}

function dateElement(
  value: string,
  includeTime = false
): HTMLTimeElement {
  const formatter = includeTime ? fullDate : shortDate;
  const node = element('time', formatter.format(new Date(value)));

  node.dateTime = value;

  return node;
}

export function renderRows(
  body: HTMLTableSectionElement,
  tickets: readonly Ticket[],
  directory: SpecialistDirectoryData,
  isStaff: boolean
): void {
  body.replaceChildren(
    ...tickets.map((ticket) => {
      const row = element('tr');

      const number = row.insertCell();
      const subject = row.insertCell();
      const status = row.insertCell();
      const priority = row.insertCell();
      const date = row.insertCell();

      number.className = 'number-cell';

      number.append(
        element('span', ticketNumber(ticket.id), 'ticket-number')
      );

      subject.className = 'subject-cell';

      const open = element('button', ticket.title, 'ticket-link');

      open.type = 'button';
      open.dataset.ticket = String(ticket.id);

      const meta = isStaff
        ? ticket.requester
        : categoryLabels[ticket.category];

      subject.append(
        open,
        element(
          'span',
          `${meta} · ${specialistName(directory, ticket.specialistId)}`,
          'ticket-meta'
        )
      );

      if (
        !isStaff &&
        ticket.history.some(
          (event) =>
            event.kind === 'reply' ||
            (event.kind === 'status' && event.resolution)
        )
      ) {
        subject.append(
          element('span', 'Есть ответ поддержки', 'reply-indicator')
        );
      }

      if (
        isStaff &&
        ticket.history.some(
          (event) => event.kind === 'requester-reply'
        )
      ) {
        subject.append(
          element('span', 'Есть ответ заявителя', 'reply-indicator')
        );
      }

      status.append(badge(ticket.status));
      priority.append(priorityMark(ticket.priority));

      date.className = 'date-cell';
      date.append(dateElement(ticket.createdAt));

      return row;
    })
  );
}

function formLabel(
  text: string,
  control: HTMLElement
): HTMLLabelElement {
  const label = element('label', text);

  label.append(control);

  return label;
}

function formButton(text: string): HTMLButtonElement {
  const button = element('button', text, 'button secondary');

  button.type = 'submit';

  return button;
}

function eventTitle(
  event: TicketEvent,
  directory: SpecialistDirectoryData
): string {
  switch (event.kind) {
    case 'created':
      return event.specialistId === undefined
        ? 'Обращение зарегистрировано'
        : `Заявка отправлена специалисту: ${specialistName(
            directory,
            event.specialistId
          )}`;

    case 'status':
      return `Статус: ${statusLabels[event.from]} → ${statusLabels[event.to]}`;

    case 'priority':
      return `Приоритет: ${priorityLabels[event.from]} → ${priorityLabels[event.to]}`;

    case 'assignment':
      return `Назначен специалист: ${specialistName(directory, event.to)}`;

    case 'reply':
      return `Ответ поддержки · ${event.author}`;

    case 'requester-reply':
      return `Ответ заявителя · ${event.author}`;
  }
}

interface DetailActions {
  changePriority: (
    form: HTMLFormElement,
    value: string
  ) => void;

  changeStatus: (
    form: HTMLFormElement,
    value: string,
    note: string
  ) => void;

  assign: (
    form: HTMLFormElement,
    specialistId: number
  ) => void;

  remove: () => void;
}

interface ReplyAction {
  role: 'requester' | 'support';

  submit: (
    form: HTMLFormElement,
    message: string
  ) => void;
}

function renderSummary(
  summary: HTMLElement,
  ticket: Ticket,
  directory: SpecialistDirectoryData
): void {
  const meta = element('div', undefined, 'detail-meta');

  meta.append(
    badge(ticket.status),
    priorityMark(ticket.priority)
  );

  const properties = element(
    'dl',
    undefined,
    'detail-properties'
  );

  for (const [label, value] of [
    ['Заявитель', element('span', ticket.requester)],
    ['Категория', element('span', categoryLabels[ticket.category])],
    [
      'Специалист',
      element('span', specialistName(directory, ticket.specialistId)),
    ],
    ['Создано', dateElement(ticket.createdAt, true)],
  ] as const) {
    const property = element('div');
    const description = element('dd');

    description.append(value);

    property.append(
      element('dt', label),
      description
    );

    properties.append(property);
  }

  summary.replaceChildren(meta, properties);
}

export function renderDetails(
  container: HTMLElement,
  ticket: Ticket,
  directory: SpecialistDirectoryData,
  reply: ReplyAction,
  actions?: DetailActions
): void {
  const summary = element(
    'div',
    undefined,
    'detail-summary'
  );

  renderSummary(summary, ticket, directory);

  const description = element(
    'section',
    undefined,
    'detail-section'
  );

  description.append(
    element('h3', 'Описание'),
    element('p', ticket.description, 'multiline')
  );

  container.replaceChildren(summary, description);

  if (actions) {
    const controls = element(
      'section',
      undefined,
      'detail-section'
    );

    controls.append(
      element('h3', 'Управление обращением'),
      statusForm(ticket, actions.changeStatus)
    );

    container.append(controls);

    if (ticket.status !== 'closed') {
      if (directory.active.length > 0) {
        controls.append(
          assignmentForm(
            ticket,
            directory.active,
            actions.assign
          )
        );
      }

      controls.append(
        priorityForm(ticket, actions.changePriority)
      );
    }
  }

  const feedback = element(
    'section',
    undefined,
    'detail-section ticket-feedback'
  );

  feedback.hidden = ticket.status === 'closed';

  feedback.append(
    element('h3', 'Обратная связь'),
    replyForm(reply)
  );

  container.append(feedback);

  const history = element(
    'section',
    undefined,
    'detail-section'
  );

  const events = element('ol', undefined, 'timeline');

  renderHistory(events, ticket, directory);

  history.append(
    element('h3', 'История обращения'),
    events
  );

  container.append(history);

  if (actions) {
    const footer = element(
      'div',
      undefined,
      'detail-section'
    );

    const remove = element(
      'button',
      'Удалить заявку',
      'button danger'
    );

    remove.type = 'button';
    remove.addEventListener('click', actions.remove);

    footer.append(remove);
    container.append(footer);
  }
}

function renderHistory(
  timeline: HTMLOListElement,
  ticket: Ticket,
  directory: SpecialistDirectoryData
): void {
  const items = [...ticket.history].reverse().map((event) => {
    const item = element('li');

    item.append(
      element('strong', eventTitle(event, directory)),
      dateElement(event.at, true)
    );

    if (
      event.kind === 'reply' ||
      event.kind === 'requester-reply'
    ) {
      item.className =
        event.kind === 'reply'
          ? 'reply-event'
          : 'reply-event requester-reply';

      item.append(
        element('p', event.message, 'multiline')
      );
    }

    if (event.kind === 'status' && event.resolution) {
      item.append(
        element('p', event.resolution, 'multiline')
      );
    }

    return item;
  });

  timeline.replaceChildren(...items);
}

// Перестраиваем карточку, сохраняя неотправленный текст и допустимый выбор.
export function rebuildDetailsPreservingDrafts(
  container: HTMLElement,
  previous: Ticket,
  ticket: Ticket,
  rebuild: () => void,
  clearField?: 'reply' | 'resolution'
): void {
  const textFields = ['reply', 'resolution'] as const;
  const selectFields = ['status', 'priority', 'specialist'] as const;
  const drafts = textFields.map((name) => {
    const control = container.querySelector<HTMLTextAreaElement>(`textarea[name="${name}"]`);
    return {
      name,
      value: control?.value ?? '',
      focused: control === document.activeElement,
      start: control?.selectionStart ?? 0,
      end: control?.selectionEnd ?? 0,
    };
  });
  const choices = selectFields.map((name) => ({
    name,
    value: container.querySelector<HTMLSelectElement>(`select[name="${name}"]`)?.value,
  }));
  const focusName = container.contains(document.activeElement)
    ? document.activeElement?.getAttribute('name')
    : null;

  rebuild();

  // Если исходное значение изменилось в другой вкладке, показываем новое.
  const unchanged = {
    status: previous.status === ticket.status,
    priority: previous.priority === ticket.priority,
    specialist: previous.specialistId === ticket.specialistId,
  };

  for (const { name, value } of choices) {
    if (!unchanged[name] || !value) continue;
    const select = container.querySelector<HTMLSelectElement>(`select[name="${name}"]`);
    if (!select || !Array.from(select.options).some((option) =>
      option.value === value && !option.disabled)) continue;

    select.value = value;
    // Обновляем доступность кнопки и поля решения обычным обработчиком формы.
    select.dispatchEvent(new Event('change'));
  }

  for (const draft of drafts) {
    const control = container.querySelector<HTMLTextAreaElement>(`textarea[name="${draft.name}"]`);
    if (!control || clearField === draft.name) continue;
    control.value = draft.value;
    if (draft.focused && !control.closest('[hidden]') && !control.disabled) {
      control.focus({ preventScroll: true });
      control.setSelectionRange(draft.start, draft.end);
    }
  }

  if (focusName && !textFields.some((name) => name === focusName)) {
    const field = selectFields.find((name) => name === focusName);
    const select = field
      ? container.querySelector<HTMLSelectElement>(`select[name="${field}"]`)
      : null;
    if (select && !select.disabled) select.focus({ preventScroll: true });
  }
}

export function refreshDetails(
  container: HTMLElement,
  ticket: Ticket,
  directory: SpecialistDirectoryData,
  isRequester: boolean,
  previous: Ticket,
  rebuild: () => void,
  directoryChanged = false
): void {
  // При изменении управляющих данных пересоздаём формы и обработчики.
  // При новом сообщении достаточно обновить историю, не трогая ввод.
  const controlsChanged = !isRequester && (
    previous.status !== ticket.status ||
    previous.priority !== ticket.priority ||
    previous.specialistId !== ticket.specialistId ||
    directoryChanged
  );

  if (controlsChanged) {
    rebuildDetailsPreservingDrafts(container, previous, ticket, rebuild);
    return;
  }

  const timeline = container.querySelector<HTMLOListElement>('.timeline');
  const summary = container.querySelector<HTMLElement>('.detail-summary');
  const feedback = container.querySelector<HTMLElement>('.ticket-feedback');

  if (timeline) renderHistory(timeline, ticket, directory);
  if (summary) renderSummary(summary, ticket, directory);
  if (feedback) feedback.hidden = ticket.status === 'closed';
}

function assignmentForm(
  ticket: Ticket,
  specialists: readonly Specialist[],
  submit: DetailActions['assign']
): HTMLFormElement {
  const form = element('form', undefined, 'detail-form');

  const select = element('select');
  select.name = 'specialist';

  const empty = new Option('Выберите специалиста', '');

  empty.disabled = true;
  select.add(empty);

  fillSpecialistOptions(select, specialists);

  select.value = specialists.some(
    (item) => item.id === ticket.specialistId
  )
    ? String(ticket.specialistId)
    : '';

  const button = formButton('Назначить');

  button.disabled = true;

  select.addEventListener('change', () => {
    button.disabled =
      Number(select.value) === ticket.specialistId ||
      !select.value;
  });

  form.append(
    formLabel('Назначить специалиста', select),
    button,
    formMessage('assignment-message')
  );

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    if (!button.disabled) {
      submit(form, Number(select.value));
    }
  });

  return form;
}

function replyForm(reply: ReplyAction): HTMLFormElement {
  const form = element('form', undefined, 'reply-form');

  form.noValidate = true;

  const message = element('textarea');

  message.name = 'reply';
  message.rows = 3;
  message.maxLength = limits.reply.max;

  message.placeholder =
    reply.role === 'requester'
      ? 'Уточните детали или ответьте на вопрос'
      : 'Что уже сделано или какие данные нужны?';

  message.required = true;

  const label =
    reply.role === 'requester'
      ? 'Ответ техподдержке'
      : 'Ответ заявителю';

  form.append(
    formLabel(label, message),
    formMessage('reply-message'),
    formButton('Отправить ответ')
  );

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    reply.submit(form, message.value);
  });

  return form;
}

function priorityForm(
  ticket: Ticket,
  submit: DetailActions['changePriority']
): HTMLFormElement {
  const form = element('form', undefined, 'detail-form');

  const select = element('select');
  select.name = 'priority';

  fillOptions(select, priorityLabels);

  select.value = ticket.priority;

  const button = formButton('Сохранить приоритет');

  button.disabled = true;

  select.addEventListener('change', () => {
    button.disabled = select.value === ticket.priority;
  });

  form.append(
    formLabel('Приоритет', select),
    button,
    formMessage('priority-message')
  );

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    if (select.value !== ticket.priority) {
      submit(form, select.value);
    }
  });

  return form;
}

// Формирование списка статусов с учётом бизнес-правил.
function statusForm(
  ticket: Ticket,
  submit: DetailActions['changeStatus']
): HTMLFormElement {
  const form = element('form', undefined, 'detail-form');

  form.noValidate = true;

  const select = element('select');
  select.name = 'status';

  // Сначала отображаем текущий статус заявки.
  select.add(
    new Option(
      statusLabels[ticket.status],
      ticket.status
    )
  );

  // Добавляем только допустимые следующие статусы.
  for (const status of allowedTransitions[ticket.status]) {
    select.add(
      new Option(statusLabels[status], status)
    );
  }

  select.value = ticket.status;

  const button = formButton('Сохранить статус');

  button.disabled = true;

  form.append(
    formLabel('Статус заявки', select),
    button
  );

  const resolution = element('textarea');

  resolution.name = 'resolution';
  resolution.rows = 3;
  resolution.maxLength = limits.resolution.max;

  resolution.placeholder =
    `Опишите выполненные действия, минимум ${limits.resolution.min} символов`;

  const resolutionField = formLabel('Решение', resolution);

  resolutionField.className = 'full-width';
  resolutionField.hidden = true;

  const message = formMessage('status-message');

  form.append(resolutionField, message);

  select.addEventListener('change', () => {
    const next = select.value;

    // Проверяем, разрешён ли выбранный переход.
    const validTransition =
      isStatus(next) &&
      canChangeStatus(ticket.status, next);

    button.disabled = !validTransition;

    // Поле решения показываем только при необходимости.
    resolutionField.hidden =
      !validTransition ||
      !isStatus(next) ||
      !requiresResolution(ticket.status, next);

    message.textContent = '';

    resolution.removeAttribute('aria-invalid');
    resolution.removeAttribute('aria-describedby');
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    const next = select.value;

    if (
      isStatus(next) &&
      canChangeStatus(ticket.status, next)
    ) {
      submit(form, next, resolution.value);
    }
  });

  return form;
}

function formMessage(id: string): HTMLParagraphElement {
  const message = element(
    'p',
    undefined,
    'form-message'
  );

  message.id = id;
  message.setAttribute('role', 'alert');

  return message;
}
