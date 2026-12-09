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

const demoSpecialists: readonly Specialist[] = [
  {
    id: 1, name: 'Анна', specialty: 'Доступы и учётные записи',
    description: 'Помогает восстановить доступ к почте и рабочим сервисам, настроить учётную запись и права на общие папки.',
    photo: { kind: 'preset', key: 'access' },
  },
  {
    id: 2, name: 'Михаил', specialty: 'Сеть и VPN',
    description: 'Разбирается с подключением к локальной сети, Wi-Fi и VPN. Поможет выяснить, где теряется соединение.',
    photo: { kind: 'preset', key: 'network' },
  },
  {
    id: 3, name: 'Даниил', specialty: 'Рабочие места и техника',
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

function parseDirectory(value: unknown): Specialist[] {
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

export class SpecialistDirectory {
  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'>) {}

  list(): Specialist[] {
    try {
      const saved = this.storage.getItem(specialistStorageKey);
      if (saved === null) return [...demoSpecialists];
      const raw: unknown = JSON.parse(saved);
      return parseDirectory(raw);
    } catch (error) {
      throw new Error('Не удалось прочитать справочник сотрудников.', { cause: error });
    }
  }

  save(profile: Omit<Specialist, 'id'>, id?: number): Specialist[] {
    const fields = validateProfile(profile);
    const specialists = this.list();
    if (id !== undefined && !specialists.some((item) => item.id === id)) {
      throw new Error('Карточка сотрудника больше недоступна.');
    }
    const nextId = id ?? (specialists.reduce((max, item) => Math.max(max, item.id), 0) + 1);
    if (!isSpecialistId(nextId)) throw new Error('Исчерпаны номера сотрудников.');
    const updated = { ...fields, id: nextId };
    const next = id === undefined ? [...specialists, updated] : specialists.map((item) => item.id === id ? updated : item);
    try {
      this.storage.setItem(specialistStorageKey, JSON.stringify(next));
    } catch (error) {
      throw new Error('Браузер не смог сохранить карточку. Проверьте доступное место в локальном хранилище.', { cause: error });
    }
    return next;
  }
}
