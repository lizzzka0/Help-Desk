import { expect, it, vi } from 'vitest';
import { SpecialistDirectory, SpecialistValidationError, specialistStorageKey, type Specialist } from '../src/specialists';

const profile = {
  name: ' Елена ', specialty: 'Поддержка программ', description: 'Помогает обновлять рабочие программы.',
  photo: { kind: 'uploaded', dataUrl: 'data:image/jpeg;base64,YQ==' },
} satisfies Omit<Specialist, 'id'>;

it('загружает три примера и восстанавливает добавленную и отредактированную карточку', () => {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  const directory = new SpecialistDirectory(storage);
  expect(directory.list()).toHaveLength(3);
  const added = directory.save(profile);
  expect(added[3]).toMatchObject({ name: 'Елена', id: 4 });
  const updated = directory.save({ ...profile, specialty: 'Программное обеспечение' }, 4);
  expect(updated).toHaveLength(4);
  expect(new SpecialistDirectory(storage).list()).toEqual(updated);
});

it('проверяет формат фото и оставляет справочник целым при ошибке записи', () => {
  const storage = { getItem: () => null, setItem: vi.fn(() => { throw new Error('quota'); }) };
  const directory = new SpecialistDirectory(storage);
  expect(() => directory.save({ ...profile, photo: { kind: 'uploaded', dataUrl: 'https://example.org/photo.jpg' } })).toThrow(SpecialistValidationError);
  expect(storage.setItem).not.toHaveBeenCalled();
  expect(() => directory.save(profile)).toThrow('Браузер не смог сохранить изменения в справочнике');
  expect(directory.list()).toHaveLength(3);
});

it('удаляет карточку старого формата и сохраняет только имя и номер для истории', () => {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  const original = new SpecialistDirectory(storage);
  const demo = original.list();
  storage.setItem(specialistStorageKey, JSON.stringify(demo));
  expect(original.remove(3)).toEqual({ id: 3, name: 'Даниил' });
  const reloaded = new SpecialistDirectory(storage);
  expect(reloaded.read()).toEqual({ active: demo.slice(0, 2), removed: [{ id: 3, name: 'Даниил' }] });
  expect(() => reloaded.remove(3)).toThrow('Карточка сотрудника больше недоступна');
  expect(reloaded.save(profile).map(({ id }) => id)).toEqual([1, 2, 4]);
});
