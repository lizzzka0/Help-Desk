import accessPhoto from './assets/specialist-access.webp';
import networkPhoto from './assets/specialist-network.webp';
import hardwarePhoto from './assets/server-room.webp';

import {
  SpecialistValidationError,
  type Specialist,
} from './specialists';

import { element } from './views';

import {
  findLeastLoadedSpecialists,
  type SpecialistWorkload,
} from './queries';

const photoUrls = {
  access: accessPhoto,
  network: networkPhoto,
  hardware: hardwarePhoto,
};

export function renderSpecialists(
  container: HTMLElement,
  specialists: readonly Specialist[],
  isStaff: boolean,
  workload?: ReadonlyMap<number, SpecialistWorkload>
): void {
  container.replaceChildren();

  // Рекомендации отображаются после успешной загрузки заявок.
  const recommendedIds = workload
    ? findLeastLoadedSpecialists(
        specialists.map((specialist) => specialist.id),
        workload
      )
    : new Set<number>();

  for (const specialist of specialists) {
    const { photo, name, specialty, description } = specialist;

    const card = element(
      'article',
      undefined,
      'specialist-card'
    );

    const image = element(
      'img',
      undefined,
      'specialist-photo'
    );

    image.alt = '';

    image.src = photo.kind === 'preset'
      ? photoUrls[photo.key]
      : photo.dataUrl;

    if (photo.kind === 'preset') {
      image.dataset.photo = photo.key;
    }

    const content = element(
      'div',
      undefined,
      'specialist-content'
    );

    const button = element(
      'button',
      isStaff ? 'Редактировать' : 'Выбрать специалиста',
      `button ${isStaff ? 'secondary' : 'primary'}`
    );

    button.type = 'button';
    button.dataset.specialist = String(specialist.id);

    button.setAttribute(
      'aria-label',
      `${isStaff ? 'Редактировать карточку' : 'Выбрать специалиста'}: ${name}`
    );

    button.disabled = !isStaff && !workload;

    const actions = element(
      'div',
      undefined,
      'specialist-actions'
    );

    actions.append(button);

    if (isStaff) {
      const remove = element(
        'button',
        'Удалить',
        'button danger'
      );

      remove.type = 'button';
      remove.dataset.specialist = String(specialist.id);
      remove.dataset.remove = '';

      remove.setAttribute(
        'aria-label',
        `Удалить карточку: ${name}`
      );

      actions.append(remove);
    }

    const counts = workload?.get(specialist.id);

    const load = workload
      ? `Активных заявок — ${counts?.active ?? 0} · Всего — ${counts?.total ?? 0}`
      : 'Загруженность —';

    content.append(
      element('p', specialty, 'specialist-role'),
      element('h2', name),
      element('p', description, 'specialist-description'),
      element('p', load, 'specialist-workload')
    );

    // Выделяем специалистов с минимальной активной нагрузкой.
    if (!isStaff && recommendedIds.has(specialist.id)) {
      card.classList.add('specialist-recommended');

      const recommendation = element(
        'p',
        'Минимальная нагрузка',
        'specialist-recommendation'
      );

      recommendation.title =
        'У специалиста наименьшее количество активных заявок.';

      content.append(recommendation);
    }

    content.append(actions);

    card.append(image, content);
    container.append(card);
  }
}

export async function preparePhoto(
  file: File
): Promise<Specialist['photo']> {
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  ) {
    throw new SpecialistValidationError(
      'photo',
      'Выберите изображение JPEG, PNG или WebP до 10 МБ.'
    );
  }

  let image: ImageBitmap;

  try {
    image = await createImageBitmap(file);
  } catch {
    throw new SpecialistValidationError(
      'photo',
      'Не удалось открыть фотографию. Выберите другой файл.'
    );
  }

  try {
    const scale = Math.min(
      1,
      600 / Math.max(image.width, image.height)
    );

    const canvas = document.createElement('canvas');

    canvas.width = Math.max(
      1,
      Math.round(image.width * scale)
    );

    canvas.height = Math.max(
      1,
      Math.round(image.height * scale)
    );

    const context = canvas.getContext('2d');

    if (!context) {
      throw new SpecialistValidationError(
        'photo',
        'Браузер не смог обработать фотографию.'
      );
    }

    context.fillStyle = '#fff';

    context.fillRect(
      0,
      0,
      canvas.width,
      canvas.height
    );

    context.drawImage(
      image,
      0,
      0,
      canvas.width,
      canvas.height
    );

    return {
      kind: 'uploaded',
      dataUrl: canvas.toDataURL('image/jpeg', 0.82),
    };

  } finally {
    image.close();
  }
}
