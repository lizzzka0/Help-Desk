import './styles.css';
import { runAsync, type AsyncState } from './async-state';
import { countByStatus, selectTickets, type TicketFilters } from './queries';
import { LocalTicketSource, type TicketSource } from './source';
import { bindThemeButtons } from './theme';
import {
  categoryLabels, isPriority, isStatus, limits, priorityLabels, TicketRegister,
  ticketNumber, TicketValidationError, validateDraft, type Ticket,
} from './tickets';
import { element, fillOptions, renderDetails, renderRows } from './views';

function requiredElement<T extends Element>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Отсутствует элемент ${selector}.`);
  return node;
}

const search = requiredElement<HTMLInputElement>('#search');
const priorityFilter = requiredElement<HTMLSelectElement>('#filter-priority');
const sort = requiredElement<HTMLSelectElement>('#sort');
const statusFilters = document.querySelectorAll<HTMLButtonElement>('[data-filter-status]');
const journalContent = requiredElement<HTMLElement>('#journal-content');
const journalMessage = requiredElement<HTMLElement>('#journal-message');
const count = requiredElement<HTMLElement>('#ticket-count');
const table = requiredElement<HTMLTableElement>('#ticket-table');
const rows = requiredElement<HTMLTableSectionElement>('#ticket-rows');
const newTicket = requiredElement<HTMLButtonElement>('#new-ticket');
const notice = requiredElement<HTMLElement>('#notice');
const createDialog = requiredElement<HTMLDialogElement>('#create-dialog');
const createForm = requiredElement<HTMLFormElement>('#create-form');
const createPriority = requiredElement<HTMLSelectElement>('#create-priority');
const detailDialog = requiredElement<HTMLDialogElement>('#detail-dialog');
const detailNumber = requiredElement<HTMLElement>('#detail-number');
const detailTitle = requiredElement<HTMLElement>('#detail-title');
const detailNotice = requiredElement<HTMLElement>('#detail-notice');
const detailContent = requiredElement<HTMLElement>('#detail-content');

const fail = new URLSearchParams(location.search).get('fail');
const source: TicketSource = new LocalTicketSource({
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
}, `${import.meta.env.BASE_URL}demo-tickets.json`, fail === 'load' || fail === 'save' ? fail : undefined);

const filters: TicketFilters = { query: '', status: 'all', priority: 'all', sort: 'newest' };
let journal: AsyncState<Ticket[]> = { status: 'idle' };
let saving = false;
let openTicketId: number | undefined;

bindThemeButtons({ light: requiredElement('#theme-light'), dark: requiredElement('#theme-dark') });

fillOptions(priorityFilter, priorityLabels);
fillOptions(createPriority, priorityLabels);
fillOptions(requiredElement<HTMLSelectElement>('#create-category'), categoryLabels);

for (const [field, rules] of Object.entries(limits)) {
  const control = createForm.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${field}"]`);
  if (control) control.maxLength = rules.max;
}

function resetFilters(): void {
  filters.query = search.value = '';
  filters.priority = priorityFilter.value = 'all';
  filters.sort = sort.value = 'newest';
  filters.status = 'all';
  renderJournal();
  search.focus();
}

function renderJournal(): void {
  newTicket.disabled = journal.status !== 'success';
  journalContent.ariaBusy = String(journal.status === 'loading');
  journalMessage.replaceChildren();
  count.hidden = true;
  table.hidden = true;

  for (const button of statusFilters) {
    button.ariaPressed = String(button.dataset.filterStatus === filters.status);
  }

  if (journal.status === 'loading') {
    journalMessage.append(element('p', 'Загружаем обращения…', 'loading'));
    return;
  }
  if (journal.status === 'error') {
    const retry = element('button', 'Повторить загрузку', 'button secondary');
    retry.type = 'button';
    retry.addEventListener('click', () => void loadJournal());
    journalMessage.append(element('p', journal.message), retry);
    return;
  }
  if (journal.status !== 'success') return;

  const totals = countByStatus(journal.data);
  for (const button of statusFilters) {
    const value = button.querySelector('[data-count]');
    const status = button.dataset.filterStatus;
    if (value) value.textContent = String(isStatus(status) ? totals[status] : journal.data.length);
  }

  const visible = selectTickets(journal.data, filters);
  renderRows(rows, visible);
  if (visible.length > 0) {
    table.hidden = false;
  } else if (journal.data.length > 0) {
    const reset = element('button', 'Сбросить фильтры', 'button secondary');
    reset.type = 'button';
    reset.addEventListener('click', resetFilters);
    journalMessage.append(element('p', 'По заданным условиям ничего не найдено.'), reset);
  } else {
    journalMessage.append(element('p', 'Журнал пока пуст. Создайте первое обращение.'));
  }
  count.textContent = `Показано ${visible.length} из ${journal.data.length}`;
  count.hidden = false;
}

function loadJournal(): Promise<void> {
  return runAsync(() => source.load(), (state) => {
    journal = state;
    renderJournal();
  });
}

function clearFormError(form: HTMLFormElement, message: HTMLElement): void {
  message.textContent = '';
  for (const control of form.querySelectorAll('[aria-invalid]')) {
    control.removeAttribute('aria-invalid');
    control.removeAttribute('aria-describedby');
  }
}

function reportFormError(form: HTMLFormElement, message: HTMLElement, error: unknown): void {
  message.textContent = error instanceof Error ? error.message : 'Не удалось сохранить обращение.';
  if (error instanceof TicketValidationError) {
    const control = form.querySelector<HTMLElement>(`[name="${error.field}"]`);
    control?.setAttribute('aria-invalid', 'true');
    control?.setAttribute('aria-describedby', message.id);
    control?.focus();
  }
}

async function saveTicket(
  form: HTMLFormElement,
  change: (register: TicketRegister) => Ticket,
  onSuccess: (ticket: Ticket) => void,
): Promise<void> {
  if (saving) return;
  const dialog = form.closest('dialog');
  const message = form.querySelector<HTMLElement>('.form-message');
  if (!dialog || !message) return;

  clearFormError(form, message);
  const controls = Array.from(dialog.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('button, input, select, textarea'));
  const enabled = controls.filter((control) => !control.disabled);
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]');
  const label = submit?.textContent ?? '';
  saving = true;
  enabled.forEach((control) => { control.disabled = true; });
  if (submit) submit.textContent = 'Сохраняем…';
  form.setAttribute('aria-busy', 'true');
  detailNotice.textContent = '';

  let changed: Ticket | undefined;
  let tickets: Ticket[];
  try {
    tickets = await source.save((current) => {
      const register = new TicketRegister(current);
      changed = change(register);
      return register.list();
    });
  } catch (error) {
    // После сбоя восстанавливаем доступ к полям, чтобы их можно было исправить или отправить повторно.
    queueMicrotask(() => {
      reportFormError(form, message, error);
      if (!(error instanceof TicketValidationError)) submit?.focus();
    });
    return;
  } finally {
    saving = false;
    enabled.forEach((control) => { control.disabled = false; });
    if (submit) submit.textContent = label;
    form.removeAttribute('aria-busy');
  }

  journal = { status: 'success', data: tickets };
  renderJournal();
  if (changed) onSuccess(changed);
}

function showDetails(ticket: Ticket): void {
  openTicketId = ticket.id;
  detailNumber.textContent = ticketNumber(ticket.id);
  detailTitle.textContent = ticket.title;
  renderDetails(detailContent, ticket, {
    changePriority: (form, priority) => {
      if (!isPriority(priority)) return;
      void saveTicket(form, (register) => register.changePriority(ticket.id, priority), (updated) => {
        showDetails(updated);
        detailNotice.textContent = 'Приоритет сохранён.';
      });
    },
    changeStatus: (form, status, note) => {
      if (!isStatus(status)) return;
      void saveTicket(form, (register) => register.changeStatus(ticket.id, status, note), (updated) => {
        showDetails(updated);
        detailNotice.textContent = 'Статус обновлён.';
      });
    },
  });
  if (!detailDialog.open) detailDialog.showModal();
  detailTitle.focus();
}

search.addEventListener('input', () => { filters.query = search.value; renderJournal(); });
priorityFilter.addEventListener('change', () => {
  filters.priority = isPriority(priorityFilter.value) ? priorityFilter.value : 'all';
  renderJournal();
});
sort.addEventListener('change', () => {
  filters.sort = sort.value === 'oldest' || sort.value === 'priority' ? sort.value : 'newest';
  renderJournal();
});
for (const button of statusFilters) {
  button.addEventListener('click', () => {
    filters.status = isStatus(button.dataset.filterStatus) ? button.dataset.filterStatus : 'all';
    renderJournal();
  });
}

newTicket.addEventListener('click', () => {
  createForm.reset();
  createPriority.value = 'normal';
  clearFormError(createForm, requiredElement('#create-message'));
  notice.textContent = '';
  createDialog.showModal();
});
createForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const data = new FormData(createForm);
  const message = requiredElement<HTMLElement>('#create-message');
  clearFormError(createForm, message);
  try {
    const draft = validateDraft({
      title: data.get('title'), requester: data.get('requester'), description: data.get('description'),
      category: data.get('category'), priority: data.get('priority'),
    });
    void saveTicket(createForm, (register) => register.create(draft), (ticket) => {
      createDialog.close();
      notice.textContent = `Обращение ${ticketNumber(ticket.id)} создано.`;
    });
  } catch (error) {
    reportFormError(createForm, message, error);
  }
});

rows.addEventListener('click', (event) => {
  if (!(event.target instanceof Element) || journal.status !== 'success') return;
  const button = event.target.closest<HTMLButtonElement>('[data-ticket]');
  const ticket = journal.data.find(({ id }) => id === Number(button?.dataset.ticket));
  if (ticket) {
    notice.textContent = '';
    detailNotice.textContent = '';
    showDetails(ticket);
  }
});
detailDialog.addEventListener('close', () => {
  const trigger = rows.querySelector<HTMLButtonElement>(`[data-ticket="${openTicketId}"]`);
  (trigger ?? search).focus();
  openTicketId = undefined;
});
createDialog.addEventListener('close', () => newTicket.focus());

for (const dialog of [createDialog, detailDialog]) {
  dialog.addEventListener('cancel', (event) => {
    if (saving) event.preventDefault();
  });
  for (const button of dialog.querySelectorAll('[data-close]')) {
    button.addEventListener('click', () => dialog.close());
  }
}

void loadJournal();
