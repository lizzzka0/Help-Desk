import { categoryLabels, limits, priorityLabels, statusLabels, ticketNumber, transitions, type Priority, type Status, type Ticket, type TicketEvent } from './tickets';
import type { Specialist } from './specialists';

const shortDate = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short', year: 'numeric' });
const fullDate = new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short' });

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function fillOptions(select: HTMLSelectElement, labels: Readonly<Record<string, string>>): void {
  for (const [value, label] of Object.entries(labels)) select.add(new Option(label, value));
}

export function fillSpecialistOptions(select: HTMLSelectElement, specialists: readonly Specialist[], fixedOptions = 1): void {
  select.options.length = fixedOptions;
  for (const { id, name, specialty } of specialists) select.add(new Option(`${name} · ${specialty}`, String(id)));
}

function specialistName(specialists: readonly Specialist[], id?: number): string {
  if (id === undefined) return 'Без назначения';
  return specialists.find((item) => item.id === id)?.name ?? `Специалист ${id}`;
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

function dateElement(value: string, includeTime = false): HTMLTimeElement {
  const formatter = includeTime ? fullDate : shortDate;
  const node = element('time', formatter.format(new Date(value)));
  node.dateTime = value;
  return node;
}

export function renderRows(body: HTMLTableSectionElement, tickets: readonly Ticket[], specialists: readonly Specialist[], isStaff: boolean): void {
  body.replaceChildren(...tickets.map((ticket) => {
    const row = element('tr');
    const number = row.insertCell();
    const subject = row.insertCell();
    const status = row.insertCell();
    const priority = row.insertCell();
    const date = row.insertCell();

    number.className = 'number-cell';
    number.append(element('span', ticketNumber(ticket.id), 'ticket-number'));
    subject.className = 'subject-cell';
    const open = element('button', ticket.title, 'ticket-link');
    open.type = 'button';
    open.dataset.ticket = String(ticket.id);
    const meta = isStaff ? ticket.requester : categoryLabels[ticket.category];
    subject.append(open, element('span', `${meta} · ${specialistName(specialists, ticket.specialistId)}`, 'ticket-meta'));
    if (!isStaff && ticket.history.some((event) => event.kind === 'reply' || (event.kind === 'status' && event.resolution))) {
      subject.append(element('span', 'Есть ответ поддержки', 'reply-indicator'));
    }
    status.append(badge(ticket.status));
    priority.append(priorityMark(ticket.priority));
    date.className = 'date-cell';
    date.append(dateElement(ticket.createdAt));
    return row;
  }));
}

function formLabel(text: string, control: HTMLElement): HTMLLabelElement {
  const label = element('label', text);
  label.append(control);
  return label;
}

function formButton(text: string): HTMLButtonElement {
  const button = element('button', text, 'button secondary');
  button.type = 'submit';
  return button;
}

function eventTitle(event: TicketEvent, specialists: readonly Specialist[]): string {
  switch (event.kind) {
    case 'created': return event.specialistId === undefined ? 'Обращение зарегистрировано' : `Заявка отправлена специалисту: ${specialistName(specialists, event.specialistId)}`;
    case 'status': return `Статус: ${statusLabels[event.from]} → ${statusLabels[event.to]}`;
    case 'priority': return `Приоритет: ${priorityLabels[event.from]} → ${priorityLabels[event.to]}`;
    case 'assignment': return `Назначен специалист: ${specialistName(specialists, event.to)}`;
    case 'reply': return `Ответ поддержки · ${event.author}`;
  }
}

interface DetailActions {
  changePriority: (form: HTMLFormElement, value: string) => void;
  changeStatus: (form: HTMLFormElement, value: string, note: string) => void;
  assign: (form: HTMLFormElement, specialistId: number) => void;
  reply: (form: HTMLFormElement, message: string) => void;
  remove: () => void;
}

export function renderDetails(container: HTMLElement, ticket: Ticket, specialists: readonly Specialist[], actions?: DetailActions): void {
  const meta = element('div', undefined, 'detail-meta');
  meta.append(badge(ticket.status), priorityMark(ticket.priority));

  const properties = element('dl', undefined, 'detail-properties');
  for (const [label, value] of [
    ['Заявитель', element('span', ticket.requester)],
    ['Категория', element('span', categoryLabels[ticket.category])],
    ['Специалист', element('span', specialistName(specialists, ticket.specialistId))],
    ['Создано', dateElement(ticket.createdAt, true)],
  ] as const) {
    const property = element('div');
    const description = element('dd');
    description.append(value);
    property.append(element('dt', label), description);
    properties.append(property);
  }

  const description = element('section', undefined, 'detail-section');
  description.append(element('h3', 'Описание'), element('p', ticket.description, 'multiline'));
  container.replaceChildren(meta, properties, description);

  if (actions && ticket.status !== 'closed') {
    const controls = element('section', undefined, 'detail-section');
    controls.append(element('h3', 'Управление обращением'));
    if (specialists.length > 0) controls.append(assignmentForm(ticket, specialists, actions.assign));
    controls.append(priorityForm(ticket, actions.changePriority), statusForm(ticket, actions.changeStatus));
    container.append(controls);

    const feedback = element('section', undefined, 'detail-section');
    feedback.append(element('h3', 'Обратная связь'), replyForm(actions.reply));
    container.append(feedback);
  }

  const history = element('section', undefined, 'detail-section');
  const events = element('ol', undefined, 'timeline');
  for (const event of [...ticket.history].reverse()) {
    const item = element('li');
    item.append(element('strong', eventTitle(event, specialists)), dateElement(event.at, true));
    if (event.kind === 'reply') {
      item.className = 'reply-event';
      item.append(element('p', event.message, 'multiline'));
    }
    if (event.kind === 'status' && event.resolution) {
      item.append(element('p', event.resolution, 'multiline'));
    }
    events.append(item);
  }
  history.append(element('h3', 'История обращения'), events);
  container.append(history);

  if (actions) {
    const footer = element('div', undefined, 'detail-section');
    const remove = element('button', 'Удалить заявку', 'button danger');
    remove.type = 'button';
    remove.addEventListener('click', actions.remove);
    footer.append(remove);
    container.append(footer);
  }
}

function assignmentForm(ticket: Ticket, specialists: readonly Specialist[], submit: DetailActions['assign']): HTMLFormElement {
  const form = element('form', undefined, 'detail-form');
  const select = element('select');
  select.name = 'specialist';
  const empty = new Option('Выберите специалиста', '');
  empty.disabled = true;
  select.add(empty);
  fillSpecialistOptions(select, specialists);
  select.value = specialists.some((item) => item.id === ticket.specialistId) ? String(ticket.specialistId) : '';
  const button = formButton('Назначить');
  button.disabled = true;
  select.addEventListener('change', () => { button.disabled = Number(select.value) === ticket.specialistId || !select.value; });
  form.append(formLabel('Назначить специалиста', select), button, formMessage('assignment-message'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!button.disabled) submit(form, Number(select.value));
  });
  return form;
}

function replyForm(submit: DetailActions['reply']): HTMLFormElement {
  const form = element('form', undefined, 'reply-form');
  form.noValidate = true;
  const message = element('textarea');
  message.name = 'reply';
  message.rows = 3;
  message.maxLength = limits.reply.max;
  message.placeholder = 'Что уже сделано или какие данные нужны?';
  message.required = true;
  form.append(formLabel('Ответ заявителю', message), formMessage('reply-message'), formButton('Отправить ответ'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submit(form, message.value);
  });
  return form;
}

function priorityForm(ticket: Ticket, submit: DetailActions['changePriority']): HTMLFormElement {
  const form = element('form', undefined, 'detail-form');
  const select = element('select');
  select.name = 'priority';
  fillOptions(select, priorityLabels);
  select.value = ticket.priority;
  const button = formButton('Сохранить приоритет');
  button.disabled = true;
  select.addEventListener('change', () => { button.disabled = select.value === ticket.priority; });
  form.append(formLabel('Приоритет', select), button, formMessage('priority-message'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (select.value !== ticket.priority) submit(form, select.value);
  });
  return form;
}

function statusForm(ticket: Ticket, submit: DetailActions['changeStatus']): HTMLFormElement {
  const form = element('form', undefined, 'detail-form');
  form.noValidate = true;
  const select = element('select');
  for (const status of transitions[ticket.status]) select.add(new Option(statusLabels[status], status));
  const button = formButton(ticket.status === 'new' ? 'Принять в работу' : 'Сменить статус');
  form.append(formLabel('Следующий статус', select), button);

  const resolution = element('textarea');
  resolution.name = 'resolution';
  resolution.rows = 3;
  resolution.maxLength = limits.resolution.max;
  resolution.placeholder = `Опишите выполненные действия, минимум ${limits.resolution.min} символов`;
  const resolutionField = formLabel('Решение', resolution);
  resolutionField.className = 'full-width';
  resolutionField.hidden = select.value !== 'resolved';
  form.append(resolutionField, formMessage('status-message'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submit(form, select.value, resolution.value);
  });
  return form;
}

function formMessage(id: string): HTMLParagraphElement {
  const message = element('p', undefined, 'form-message');
  message.id = id;
  message.setAttribute('role', 'alert');
  return message;
}
