export const specialistStorageKey = 'help-desk.specialists.v1';

export type PresetPhoto = 'access' | 'network' | 'hardware';
type SpecialistPhoto = { kind: 'preset'; key: PresetPhoto } | { kind: 'uploaded'; dataUrl: string };

export interface Specialist {
  readonly id: number;
  readonly name: string;
  readonly specialty: string;
  readonly description: string;
  readonly photo: SpecialistPhoto;
}

type RemovedSpecialist = Pick<Specialist, 'id' | 'name'>;

export interface SpecialistDirectoryData {
  active: Specialist[];
  removed: RemovedSpecialist[];
}

const demoSpecialists: readonly Specialist[] = [
  {
    id: 1, name: 'Елизавета', specialty: 'Доступы и учётные записи',
    description: 'Помогает восстановить доступ к почте и рабочим сервисам, настроить учётную запись и права на общие папки.',
    photo: { kind: 'preset', key: 'access' },
  },
  {
    id: 2, name: 'Владислав', specialty: 'Сеть и VPN',
    description: 'Разбирается с подключением к локальной сети, Wi-Fi и VPN. Поможет выяснить, где теряется соединение.',
    photo: { kind: 'preset', key: 'network' },
  },
  {
    id: 3, name: 'Данил', specialty: 'Рабочие места и техника',
    description: 'Настраивает компьютеры, мониторы и принтеры. Поможет с установкой программ и диагностикой оборудования.',
    photo: { kind: 'preset', key: 'hardware' },
  },
];

export const specialistFields = {
  name: { label: 'Имя', min: 2, max: 60 },
  specialty: { label: 'Специализация', min: 3, max: 70 },
  description: { label: 'Описание', min: 10, max: 400 },
} as const;

export function isSpecialistId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isPhoto(value: unknown): value is SpecialistPhoto {
  if (typeof value !== 'object' || value === null || !('kind' in value)) return false;
  if (value.kind === 'preset' && 'key' in value) {
    return value.key === 'access' || value.key === 'network' || value.key === 'hardware';
  }
  return value.kind === 'uploaded' && 'dataUrl' in value && typeof value.dataUrl === 'string' &&
    value.dataUrl.length < 550_000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value.dataUrl);
}

export class SpecialistValidationError extends Error {
  constructor(readonly field: keyof typeof specialistFields | 'photo', message: string) {
    super(message);
  }
}

export function validateSpecialistText(value: unknown, field: keyof typeof specialistFields): string {
  const { label, min, max } = specialistFields[field];
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length < min || text.length > max) {
    throw new SpecialistValidationError(field, `Поле «${label}» должно содержать от ${min} до ${max} символов.`);
  }
  return text;
}

function validateProfile(input: Record<keyof Omit<Specialist, 'id'>, unknown>): Omit<Specialist, 'id'> {
  const name = validateSpecialistText(input.name, 'name');
  const specialty = validateSpecialistText(input.specialty, 'specialty');
  const description = validateSpecialistText(input.description, 'description');
  if (!isPhoto(input.photo)) throw new SpecialistValidationError('photo', 'Выберите фотографию в формате JPEG, PNG или WebP.');
  return { name, specialty, description, photo: input.photo };
}

function parseActiveSpecialists(value: unknown): Specialist[] {
  if (!Array.isArray(value)) throw new Error('Некорректный список сотрудников.');
  const ids = new Set<number>();
  return value.map((item: unknown) => {
    if (!item || typeof item !== 'object' || !('id' in item) || !isSpecialistId(item.id) || ids.has(item.id) ||
        !('name' in item) || !('specialty' in item) || !('description' in item) || !('photo' in item)) {
      throw new Error('Некорректная карточка сотрудника.');
    }
    ids.add(item.id);
    return { ...validateProfile(item), id: item.id };
  });
}

function parseRemovedSpecialists(value: unknown, active: readonly Specialist[]): RemovedSpecialist[] {
  if (!Array.isArray(value)) throw new Error('Некорректный список удалённых сотрудников.');
  const ids = new Set(active.map(({ id }) => id));
  return value.map((item: unknown) => {
    if (!item || typeof item !== 'object' || !('id' in item) || !isSpecialistId(item.id) ||
        ids.has(item.id) || !('name' in item)) {
      throw new Error('Некорректная запись об удалённом сотруднике.');
    }
    ids.add(item.id);
    return { id: item.id, name: validateSpecialistText(item.name, 'name') };
  });
}

export class SpecialistDirectory {
  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'>) {}

  list(): Specialist[] {
    return this.read().active;
  }

  read(): SpecialistDirectoryData {
    try {
      const saved = this.storage.getItem(specialistStorageKey);
      if (saved === null) return { active: [...demoSpecialists], removed: [] };
      const raw: unknown = JSON.parse(saved);
      if (Array.isArray(raw)) return { active: parseActiveSpecialists(raw), removed: [] };
      if (!raw || typeof raw !== 'object' || !('active' in raw) || !('removed' in raw)) {
        throw new Error('Неизвестный формат справочника.');
      }
      const active = parseActiveSpecialists(raw.active);
      return { active, removed: parseRemovedSpecialists(raw.removed, active) };
    } catch (error) {
      throw new Error('Не удалось прочитать справочник сотрудников.', { cause: error });
    }
  }

  save(profile: Omit<Specialist, 'id'>, id?: number): Specialist[] {
    const fields = validateProfile(profile);
    const { active, removed } = this.read();
    if (id !== undefined && !active.some((item) => item.id === id)) {
      throw new Error('Карточка сотрудника больше недоступна.');
    }
    const nextId = id ?? ([...active, ...removed].reduce((max, item) => Math.max(max, item.id), 0) + 1);
    if (!isSpecialistId(nextId)) throw new Error('Исчерпаны номера сотрудников.');
    const updated = { ...fields, id: nextId };
    const next = id === undefined ? [...active, updated] : active.map((item) => item.id === id ? updated : item);
    this.write({ active: next, removed });
    return next;
  }

  remove(id: number): RemovedSpecialist {
    const { active, removed } = this.read();
    const specialist = active.find((item) => item.id === id);
    if (!specialist) throw new Error('Карточка сотрудника больше недоступна.');
    const entry = { id, name: specialist.name };
    // Для отображения прежних назначений сохраняем только идентификатор и имя.
    this.write({ active: active.filter((item) => item.id !== id), removed: [...removed, entry] });
    return entry;
  }

  private write(data: SpecialistDirectoryData): void {
    try {
      this.storage.setItem(specialistStorageKey, JSON.stringify(data));
    } catch (error) {
      throw new Error('Браузер не смог сохранить изменения в справочнике.', { cause: error });
    }
  }
}
