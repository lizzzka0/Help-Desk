import { describe, expect, it } from 'vitest';

import {
  findLeastLoadedSpecialists,
  type SpecialistWorkload,
} from '../src/queries';

describe('Рекомендация специалистов', () => {
  it('определяет специалиста с минимальной нагрузкой', () => {
    const workload = new Map<number, SpecialistWorkload>([
      [1, { active: 5, total: 8 }],
      [2, { active: 3, total: 6 }],
      [3, { active: 1, total: 4 }],
    ]);

    expect(
      findLeastLoadedSpecialists([1, 2, 3], workload)
    ).toEqual(new Set([3]));
  });

  it('рекомендует всех специалистов с одинаковой минимальной нагрузкой', () => {
    const workload = new Map<number, SpecialistWorkload>([
      [1, { active: 1, total: 7 }],
      [2, { active: 3, total: 5 }],
      [3, { active: 1, total: 2 }],
    ]);

    expect(
      findLeastLoadedSpecialists([1, 2, 3], workload)
    ).toEqual(new Set([1, 3]));
  });

  it('учитывает специалистов без заявок', () => {
    const workload = new Map<number, SpecialistWorkload>([
      [1, { active: 2, total: 4 }],
      [2, { active: 3, total: 5 }],
    ]);

    expect(
      findLeastLoadedSpecialists([1, 2, 3], workload)
    ).toEqual(new Set([3]));
  });

  it('не рекомендует удалённых специалистов', () => {
    const workload = new Map<number, SpecialistWorkload>([
      [1, { active: 3, total: 5 }],
      [2, { active: 2, total: 4 }],
      [3, { active: 0, total: 1 }],
    ]);

    expect(
      findLeastLoadedSpecialists([1, 2], workload)
    ).toEqual(new Set([2]));
  });

  it('возвращает пустое множество при отсутствии специалистов', () => {
    const workload = new Map<number, SpecialistWorkload>();

    expect(
      findLeastLoadedSpecialists([], workload)
    ).toEqual(new Set());
  });

  it('рекомендует всех специалистов при отсутствии активных заявок', () => {
    const workload = new Map<number, SpecialistWorkload>([
      [1, { active: 0, total: 5 }],
      [2, { active: 0, total: 3 }],
      [3, { active: 0, total: 7 }],
    ]);

    expect(
      findLeastLoadedSpecialists([1, 2, 3], workload)
    ).toEqual(new Set([1, 2, 3]));
  });

  it('пересчитывает рекомендацию при изменении нагрузки', () => {
    const workload = new Map<number, SpecialistWorkload>([
      [1, { active: 1, total: 3 }],
      [2, { active: 2, total: 4 }],
    ]);

    expect(
      findLeastLoadedSpecialists([1, 2], workload)
    ).toEqual(new Set([1]));

    workload.set(1, { active: 3, total: 5 });

    expect(
      findLeastLoadedSpecialists([1, 2], workload)
    ).toEqual(new Set([2]));
  });
});
