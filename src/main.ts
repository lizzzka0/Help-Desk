import './styles.css';
import { runAsync, type AsyncState } from './async-state';
import { countBySpecialist, countByStatus, selectTickets, type TicketFilters } from './queries';
import { LocalTicketSource, storageKey } from './source';
import { getTicketStatistics } from './queries';
import { renderStatistics } from './statistics-view';
import { preparePhoto, renderSpecialists } from './specialist-views';
import {
  isSpecialistId, SpecialistDirectory, SpecialistValidationError, specialistStorageKey,
  validateSpecialistText, type Specialist, type SpecialistDirectoryData,
} from './specialists';
import { bindThemeButtons } from './theme';
import {
  categoryLabels, isPriority, isStatus, limits, priorityLabels, TicketRegister,
  ticketNumber, TicketValidationError, validateDraft, type Ticket,
} from './tickets';
import { element, fillOptions, fillSpecialistOptions, refreshDetails, rebuildDetailsPreservingDrafts, renderDetails, renderRows } from './views';

function requiredElement<T extends Element>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Отсутствует элемент ${selector}.`);
  return node;
}

const pageTitles = {
  specialists: 'Специалисты поддержки',
  'my-tickets': 'Мои обращения',
  support: 'Очередь заявок',
  staff: 'Сотрудники',
} as const;

type Page = keyof typeof pageTitles;
type Removal = { kind: 'ticket' | 'specialist'; id: number };

function pageFromHash(): Page {
  const name = location.hash.slice(1);
  switch (name) {
    case 'my-tickets':
    case 'support':
    case 'staff': return name;
    default: return 'specialists';
  }
}

const pageTitle = requiredElement<HTMLElement>('#page-title');
const clientNav = requiredElement<HTMLElement>('#client-nav');
const supportNav = requiredElement<HTMLElement>('#support-nav');
const directoryPanel = requiredElement<HTMLElement>('#directory-panel');
const directoryMessage = requiredElement<HTMLElement>('#directory-message');
const specialistCards = requiredElement<HTMLElement>('#specialist-cards');
const journalPanel = requiredElement<HTMLElement>('#journal-panel');
const journalContent = requiredElement<HTMLElement>('#journal-content');
const statisticsPanel = element(
  'section',
  undefined,
  'ticket-statistics'
);
statisticsPanel.hidden = true;
journalContent.prepend(statisticsPanel);
const journalMessage = requiredElement<HTMLElement>('#journal-message');
const loadFeedback = requiredElement<HTMLElement>('#load-feedback');
const count = requiredElement<HTMLElement>('#ticket-count');
const table = requiredElement<HTMLTableElement>('#ticket-table');
const rows = requiredElement<HTMLTableSectionElement>('#ticket-rows');
const search = requiredElement<HTMLInputElement>('#search');
const priorityFilter = requiredElement<HTMLSelectElement>('#filter-priority');
const assigneeFilter = requiredElement<HTMLSelectElement>('#filter-assignee');
const sort = requiredElement<HTMLSelectElement>('#sort');
const statusFilters = document.querySelectorAll<HTMLButtonElement>('[data-filter-status]');

const newTicket = requiredElement<HTMLButtonElement>('#new-ticket');
const newSpecialist = requiredElement<HTMLButtonElement>('#new-specialist');
const notice = requiredElement<HTMLElement>('#notice');
const createDialog = requiredElement<HTMLDialogElement>('#create-dialog');
const createForm = requiredElement<HTMLFormElement>('#create-form');
const createPriority = requiredElement<HTMLSelectElement>('#create-priority');
const createSpecialist = requiredElement<HTMLSelectElement>('#create-specialist');
const detailDialog = requiredElement<HTMLDialogElement>('#detail-dialog');
const detailNumber = requiredElement<HTMLElement>('#detail-number');
const detailTitle = requiredElement<HTMLElement>('#detail-title');
const detailNotice = requiredElement<HTMLElement>('#detail-notice');
const detailContent = requiredElement<HTMLElement>('#detail-content');
const staffDialog = requiredElement<HTMLDialogElement>('#staff-dialog');
const staffForm = requiredElement<HTMLFormElement>('#staff-form');
const deleteDialog = requiredElement<HTMLDialogElement>('#delete-dialog');
const deleteForm = requiredElement<HTMLFormElement>('#delete-form');
const dialogs = [createDialog, detailDialog, staffDialog, deleteDialog];

const storage = {
  getItem: (key: string) => localStorage.getItem(key),
  setItem: (key: string, value: string) => localStorage.setItem(key, value),
};
const fail = new URLSearchParams(location.search).get('fail');
const source = new LocalTicketSource(storage, `${import.meta.env.BASE_URL}demo-tickets.json`,
  fail === 'load' || fail === 'save' ? fail : undefined);
const directory = new SpecialistDirectory(storage);

const filters: TicketFilters = { query: '', status: 'all', priority: 'all', sort: 'newest' };
let page: Page = pageFromHash();
let journal: AsyncState<Ticket[]> = { status: 'idle' };
let staffData: SpecialistDirectoryData = { active: [], removed: [] };
let saving = false;
let pendingTicketSync = false;
let pendingDirectorySync = false;
let displayedTicket: Ticket | undefined;
let openTicketId: number | undefined;
let ticketTrigger: HTMLButtonElement | undefined;
let editingSpecialist: Specialist | undefined;
let pendingRemoval: Removal | undefined;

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
  filters.specialist = undefined;
  assigneeFilter.value = 'all';
}

function selectPage(next: Page, focusHeading = false): void {
  page = next;
  const isStaff = page === 'support' || page === 'staff';
  clientNav.hidden = isStaff;
  supportNav.hidden = !isStaff;
  directoryPanel.hidden = page !== 'specialists' && page !== 'staff';
  journalPanel.hidden = !directoryPanel.hidden;
  requiredElement<HTMLElement>('#assignee-filter-group').hidden = page !== 'support';
  newTicket.hidden = page !== 'my-tickets';
  newSpecialist.hidden = page !== 'staff';
  pageTitle.textContent = pageTitles[page];

  for (const link of document.querySelectorAll<HTMLElement>('[data-page], [data-role]')) {
    if (link.dataset.page === page) link.setAttribute('aria-current', 'page');
    else if (link.dataset.role === (isStaff ? 'support' : 'client')) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
  notice.textContent = '';
  resetFilters();
  renderPage();
  if (focusHeading) pageTitle.focus();
}

function readDirectory(): void {
  try {
    staffData = directory.read();
    directoryMessage.textContent = '';
  } catch (error) {
    staffData = { active: [], removed: [] };
    directoryMessage.textContent = error instanceof Error ? error.message : 'Не удалось загрузить сотрудников.';
  }
  newSpecialist.disabled = Boolean(directoryMessage.textContent);
  const currentFilter = assigneeFilter.value;
  fillSpecialistOptions(assigneeFilter, staffData.active, 2);
  assigneeFilter.value = currentFilter;
  if (!assigneeFilter.value) {
    assigneeFilter.value = 'all';
    filters.specialist = undefined;
  }
}

function renderPage(): void {
  const canSubmit = journal.status === 'success' && staffData.active.length > 0;
  newTicket.disabled = !canSubmit;
  loadFeedback.replaceChildren();
  if (!journalPanel.hidden && journal.status === 'loading') {
    loadFeedback.append(element('p', 'Загружаем обращения…', 'loading'));
  }
  if (journal.status === 'error') {
    const retry = element('button', 'Повторить загрузку', 'button secondary');
    retry.type = 'button';
    retry.addEventListener('click', () => void loadJournal());
    loadFeedback.append(element('p', journal.message), retry);
  }

  if (directoryPanel.hidden) {
    renderJournal();
    statisticsPanel.hidden =
  page !== 'support' || journal.status !== 'success';

if (page === 'support' && journal.status === 'success') {
  const activeSpecialistIds = new Set(
    staffData.active.map((specialist) => specialist.id)
  );

  const statistics = getTicketStatistics(
    journal.data,
    activeSpecialistIds
  );

  renderStatistics(statisticsPanel, statistics);
}
  } else {
    const workload = journal.status === 'success' ? countBySpecialist(journal.data) : undefined;
    renderSpecialists(specialistCards, staffData.active, page === 'staff', workload);
    if (staffData.active.length === 0 && !directoryMessage.textContent) {
      specialistCards.append(element('p', 'В каталоге пока нет специалистов.'));
    }
  }
}

function ticketsForPage(): Ticket[] {
  if (journal.status !== 'success') return [];
  return page === 'my-tickets' ? journal.data.filter((ticket) => ticket.submittedFromPortal) : journal.data;
}

function renderJournal(): void {
  journalContent.ariaBusy = String(journal.status === 'loading');
  journalMessage.replaceChildren();
  count.hidden = true;
  table.hidden = true;

  const tickets = ticketsForPage();
  const totals = countByStatus(tickets);
  for (const button of statusFilters) {
    const status = button.dataset.filterStatus;
    button.ariaPressed = String(status === filters.status);
    const value = button.querySelector('[data-count]');
    if (value) value.textContent = journal.status === 'success' ? String(isStatus(status) ? totals[status] : tickets.length) : '';
  }
  if (journal.status !== 'success') return;

  const visible = selectTickets(tickets, filters, new Set(staffData.active.map(({ id }) => id)));
  renderRows(rows, visible, staffData, page === 'support');
  if (visible.length > 0) {
    table.hidden = false;
  } else if (tickets.length > 0) {
    const reset = element('button', 'Сбросить фильтры', 'button secondary');
    reset.type = 'button';
    reset.addEventListener('click', () => {
      resetFilters();
      renderJournal();
      search.focus();
    });
    journalMessage.append(element('p', 'По заданным условиям ничего не найдено.'), reset);
  } else if (page === 'my-tickets') {
    const link = element('a', 'Выбрать специалиста', 'button secondary');
    link.href = '#specialists';
    journalMessage.append(element('p', 'Здесь появятся отправленные тобой обращения и ответы поддержки.'), link);
  } else {
    journalMessage.append(element('p', 'В очереди пока нет обращений.'));
  }
  count.textContent = `Показано ${visible.length} из ${tickets.length}`;
  count.hidden = false;
}

function loadJournal(): Promise<void> {
  return runAsync(() => source.load(), (state) => {
    journal = state;
    renderPage();
    if (state.status === 'success') syncOpenDetails();
  });
}

function clearFormError(form: HTMLFormElement, message: HTMLElement): void {
  message.textContent = '';
  for (const control of form.querySelectorAll('[aria-invalid]')) {
    control.removeAttribute('aria-invalid');
    if (control.getAttribute('aria-describedby') === message.id) control.removeAttribute('aria-describedby');
  }
}

function reportFormError(form: HTMLFormElement, message: HTMLElement, error: unknown): void {
  message.textContent = error instanceof Error ? error.message : 'Не удалось сохранить изменения.';
  if (error instanceof TicketValidationError || error instanceof SpecialistValidationError) {
    const control = form.querySelector<HTMLElement>(`[name="${error.field}"]`);
    control?.setAttribute('aria-invalid', 'true');
    if (!control?.hasAttribute('aria-describedby')) control?.setAttribute('aria-describedby', message.id);
    control?.focus();
  }
}

async function submitForm<T>(form: HTMLFormElement, operation: () => Promise<T>, onSuccess: (result: T) => void): Promise<void> {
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

  let result: { value: T } | { error: unknown };
  try {
    result = { value: await operation() };
  } catch (error) {
    result = { error };
  } finally {
    saving = false;
    enabled.forEach((control) => { control.disabled = false; });
    if (submit) submit.textContent = label;
    form.removeAttribute('aria-busy');
  }

  try {
    if ('value' in result) onSuccess(result.value);
    else {
      submit?.focus();
      reportFormError(form, message, result.error);
    }
  } finally {
    // Не перестраиваем форму, пока её данные сохраняются.
    flushStorageSync();
    if ('error' in result && !form.isConnected && detailDialog.open) {
      detailNotice.textContent = result.error instanceof Error
        ? result.error.message : 'Не удалось сохранить изменения.';
    }
  }
}

function saveTicket(form: HTMLFormElement, change: (register: TicketRegister) => Ticket, onSuccess: (ticket: Ticket) => void): Promise<void> {
  detailNotice.textContent = '';
  return submitForm(form, async () => {
    let changed: Ticket | undefined;
    const tickets = await source.save((current, lastId) => {
      const register = new TicketRegister(current, lastId);
      changed = change(register);
      return register.list();
    });
    return { tickets, changed };
  }, ({ tickets, changed }) => {
    journal = { status: 'success', data: tickets };
    renderPage();
    if (changed) onSuccess(changed);
  });
}

function requireSpecialist(id: number): void {
  if (!isSpecialistId(id) || !directory.list().some((person) => person.id === id)) {
    throw new TicketValidationError('specialist', 'Выберите специалиста из справочника.');
  }
}

function confirmRemoval(target: Removal, summary: string): void {
  pendingRemoval = target;
  const isTicket = target.kind === 'ticket';
  requiredElement('#delete-title').textContent = isTicket ? 'Удалить заявку?' : 'Удалить карточку специалиста?';
  requiredElement('#delete-summary').textContent = summary;
  requiredElement('#delete-warning').textContent = isTicket
    ? 'Заявка будет удалена вместе с ответами и историей.'
    : 'Карточка исчезнет из каталога. Уже назначенные заявки и их история сохранятся.';
  requiredElement('#delete-confirm').textContent = isTicket ? 'Удалить заявку' : 'Удалить карточку';
  clearFormError(deleteForm, requiredElement('#delete-message'));
  deleteDialog.showModal();
}

function showDetails(ticket: Ticket, focusHeading = true): void {
  openTicketId = ticket.id;
  displayedTicket = ticket;
  detailNumber.textContent = ticketNumber(ticket.id);
  detailTitle.textContent = ticket.title;
  const isStaff = page === 'support';
  function update(form: HTMLFormElement, change: (register: TicketRegister) => Ticket, feedback: string, returnToReply = false): void {
    void saveTicket(form, change, (updated) => {
      if (!detailDialog.open) return;
      const clearField = returnToReply
        ? 'reply'
        : form.querySelector('textarea[name="resolution"]') ? 'resolution' : undefined;
      rebuildDetailsPreservingDrafts(
        detailContent, ticket, updated,
        () => showDetails(updated, false), clearField,
      );
      if (returnToReply) detailContent.querySelector<HTMLTextAreaElement>('textarea[name="reply"]')?.focus({ preventScroll: true });
      detailNotice.textContent = feedback;
    });
  }
  renderDetails(detailContent, ticket, staffData, {
    role: isStaff ? 'support' : 'requester',
    submit: (form, message) => {
      update(form, (register) => {
        if (!isStaff) return register.requesterReply(ticket.id, message);
        const active = register.get(ticket.id);
        const author = staffData.active.find((person) => person.id === active.specialistId)?.name ?? 'Служба поддержки';
        return register.reply(ticket.id, message, author);
      }, 'Ответ отправлен.', true);
    },
  }, isStaff ? {
    changePriority: (form, priority) => {
      if (isPriority(priority)) update(form, (register) => register.changePriority(ticket.id, priority), 'Приоритет сохранён.');
    },
    changeStatus: (form, status, note) => {
      if (isStatus(status)) update(form, (register) => {
        if (register.get(ticket.id).status !== ticket.status) {
          throw new Error('Статус изменился в другой вкладке. Проверьте актуальное состояние и повторите действие.');
        }
        return register.changeStatus(ticket.id, status, note);
      }, 'Статус обновлён.');
    },
    assign: (form, specialistId) => {
      update(form, (register) => {
        requireSpecialist(specialistId);
        return register.assign(ticket.id, specialistId);
      }, 'Специалист назначен.');
    },
    remove: () => confirmRemoval({ kind: 'ticket', id: ticket.id }, `${ticketNumber(ticket.id)} · ${ticket.title}`),
  } : undefined);
  if (!detailDialog.open) detailDialog.showModal();
  if (focusHeading) detailTitle.focus();
}

function openCreate(trigger: HTMLButtonElement, specialistId?: number): void {
  if (journal.status !== 'success' || staffData.active.length === 0) return;
  ticketTrigger = trigger;
  createForm.reset();
  createPriority.value = 'normal';
  fillSpecialistOptions(createSpecialist, staffData.active);
  createSpecialist.value = specialistId === undefined ? '' : String(specialistId);
  clearFormError(createForm, requiredElement('#create-message'));
  notice.textContent = '';
  createDialog.showModal();
}

function openStaffForm(specialist?: Specialist): void {
  editingSpecialist = specialist;
  staffForm.reset();
  clearFormError(staffForm, requiredElement('#staff-message'));
  requiredElement('#staff-heading').textContent = specialist ? 'Карточка сотрудника' : 'Новый сотрудник';
  requiredElement('#photo-hint').textContent = specialist ? 'Оставь поле пустым, чтобы сохранить текущее фото.' : 'JPEG, PNG или WebP, до 10 МБ.';
  for (const field of ['name', 'specialty', 'description'] as const) {
    requiredElement<HTMLInputElement | HTMLTextAreaElement>(`#staff-form [name="${field}"]`).value = specialist?.[field] ?? '';
  }
  notice.textContent = '';
  staffDialog.showModal();
}

search.addEventListener('input', () => { filters.query = search.value; renderJournal(); });
priorityFilter.addEventListener('change', () => {
  filters.priority = isPriority(priorityFilter.value) ? priorityFilter.value : 'all';
  renderJournal();
});
assigneeFilter.addEventListener('change', () => {
  const id = Number(assigneeFilter.value);
  filters.specialist = assigneeFilter.value === 'unassigned' ? 'unassigned' : isSpecialistId(id) ? id : undefined;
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

newTicket.addEventListener('click', () => openCreate(newTicket));
newSpecialist.addEventListener('click', () => openStaffForm());
specialistCards.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLButtonElement>('[data-specialist]');
  if (!button) return;
  const specialist = staffData.active.find((person) => person.id === Number(button.dataset.specialist));
  if (!specialist) return;
  if (page === 'staff' && button.hasAttribute('data-remove')) {
    confirmRemoval({ kind: 'specialist', id: specialist.id }, specialist.name);
  } else if (page === 'staff') openStaffForm(specialist);
  else if (page === 'specialists') openCreate(button, specialist.id);
});

createForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const data = new FormData(createForm);
  const message = requiredElement<HTMLElement>('#create-message');
  clearFormError(createForm, message);
  try {
    const specialistId = Number(data.get('specialist'));
    requireSpecialist(specialistId);
    const draft = validateDraft({
      title: data.get('title'), requester: data.get('requester'), description: data.get('description'),
      category: data.get('category'), priority: data.get('priority'),
    });
    void saveTicket(createForm, (register) => {
      requireSpecialist(specialistId);
      return register.create({ ...draft, specialistId, submittedFromPortal: true });
    }, (ticket) => {
      createDialog.close();
      if (page !== 'my-tickets') location.hash = 'my-tickets';
      selectPage('my-tickets', true);
      notice.textContent = `Обращение ${ticketNumber(ticket.id)} отправлено специалисту.`;
    });
  } catch (error) {
    reportFormError(createForm, message, error);
  }
});

staffForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const data = new FormData(staffForm);
  const savedProfile = editingSpecialist;

  void submitForm(staffForm, async () => {
    const name = validateSpecialistText(data.get('name'), 'name');
    const specialty = validateSpecialistText(data.get('specialty'), 'specialty');
    const description = validateSpecialistText(data.get('description'), 'description');
    const file = data.get('photo');
    const photo = file instanceof File && file.size > 0 ? await preparePhoto(file) : savedProfile?.photo;
    if (!photo) throw new SpecialistValidationError('photo', 'Добавь фотографию сотрудника.');
    return directory.save({ name, specialty, description, photo }, savedProfile?.id);
  }, () => {
    readDirectory();
    renderPage();
    staffDialog.close();
    notice.textContent = savedProfile ? 'Карточка сотрудника обновлена.' : 'Сотрудник добавлен в справочник.';
  });
});

deleteForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const removal = pendingRemoval;
  if (!removal) return;
  if (removal.kind === 'ticket' && page === 'support') {
    void saveTicket(deleteForm, (register) => register.remove(removal.id), (ticket) => {
      deleteDialog.close();
      detailDialog.close();
      notice.textContent = `Заявка ${ticketNumber(ticket.id)} удалена.`;
    });
  } else if (removal.kind === 'specialist' && page === 'staff') {
    void submitForm(deleteForm, async () => directory.remove(removal.id), ({ name }) => {
      deleteDialog.close();
      readDirectory();
      renderPage();
      newSpecialist.focus();
      notice.textContent = `Карточка специалиста «${name}» удалена.`;
    });
  }
});

deleteDialog.addEventListener('close', () => { if (!deleteDialog.open) pendingRemoval = undefined; });

rows.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLButtonElement>('[data-ticket]');
  const ticket = ticketsForPage().find(({ id }) => id === Number(button?.dataset.ticket));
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
  displayedTicket = undefined;
});
createDialog.addEventListener('close', () => {
  if (ticketTrigger?.getClientRects().length) ticketTrigger.focus();
  else pageTitle.focus();
  ticketTrigger = undefined;
});
staffDialog.addEventListener('close', () => {
  const trigger = specialistCards.querySelector<HTMLButtonElement>(`[data-specialist="${editingSpecialist?.id}"]`);
  (trigger ?? newSpecialist).focus();
  editingSpecialist = undefined;
});

for (const dialog of dialogs) {
  dialog.addEventListener('cancel', (event) => { if (saving) event.preventDefault(); });
  for (const button of dialog.querySelectorAll('button[data-close]')) {
    button.addEventListener('click', () => dialog.close());
  }
}

window.addEventListener('hashchange', () => {
  const next = pageFromHash();
  if (page !== next) {
    for (const dialog of [...dialogs].reverse()) dialog.close();
    selectPage(next, true);
  }
});
// Обновляем открытую карточку по актуальному журналу.
function syncOpenDetails(directoryChanged = false): void {
  if (!detailDialog.open || journal.status !== 'success') return;

  const updated = ticketsForPage().find(({ id }) => id === openTicketId);
  if (!updated) {
    if (deleteDialog.open) deleteDialog.close();
    detailDialog.close();
    notice.textContent = 'Открытая заявка больше недоступна.';
    return;
  }

  const previous = displayedTicket;
  if (!previous || previous.id !== updated.id) {
    showDetails(updated, false);
    return;
  }

  refreshDetails(
    detailContent, updated, staffData, page === 'my-tickets',
    previous, () => showDetails(updated, false), directoryChanged,
  );
  displayedTicket = updated;
}

// Читаем свежие данные, а не полагаемся на старое значение из события storage.
function syncFromStorage(ticketChanged: boolean, directoryChanged: boolean): void {
  if (saving) {
    pendingTicketSync ||= ticketChanged;
    pendingDirectorySync ||= directoryChanged;
    return;
  }

  if (directoryChanged) readDirectory();

  if (ticketChanged && journal.status === 'success') {
    try {
      const tickets = source.readSaved();
      if (tickets === undefined) {
        renderPage();
        syncOpenDetails(directoryChanged);
        void loadJournal();
        return;
      }
      journal = { status: 'success', data: tickets };
    } catch (error) {
      journal = {
        status: 'error',
        message: error instanceof Error ? error.message : 'Не удалось обновить обращения.',
      };
      if (deleteDialog.open) deleteDialog.close();
      if (detailDialog.open) detailDialog.close();
    }
  }

  renderPage();
  syncOpenDetails(directoryChanged);
}

function flushStorageSync(): void {
  const ticketChanged = pendingTicketSync;
  const directoryChanged = pendingDirectorySync;
  pendingTicketSync = false;
  pendingDirectorySync = false;

  if (ticketChanged || directoryChanged) {
    syncFromStorage(ticketChanged, directoryChanged);
  }
}

window.addEventListener('storage', (event) => {
  const ticketChanged = event.key === storageKey || event.key === null;
  const directoryChanged = event.key === specialistStorageKey || event.key === null;
  if (ticketChanged || directoryChanged) {
    syncFromStorage(ticketChanged, directoryChanged);
  }
});

readDirectory();
selectPage(page);
void loadJournal();
