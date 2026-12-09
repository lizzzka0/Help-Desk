import { element } from './views';
import type { TicketStatistics } from './queries';

export function renderStatistics(
  container: HTMLElement,
  statistics: TicketStatistics
): void {
  const heading = element('h2', 'Обзор обращений');
  const grid = element('div', undefined, 'statistics-grid');

  const metrics = [
    {
      label: 'Активные заявки',
      value: String(statistics.active),
      style: 'active',
    },
    {
      label: 'Критические активные',
      value: String(statistics.urgent),
      style: 'urgent',
    },
    {
      label: 'Без активного специалиста',
      value: String(statistics.unassigned),
      style: 'unassigned',
    },
    {
      label: 'Решённые и закрытые',
      value: statistics.total === 0
        ? '—'
        : `${statistics.completionRate}%`,
      style: 'completed',
    },
  ];

  for (const metric of metrics) {
    const card = element(
      'article',
      undefined,
      `statistics-card statistics-${metric.style}`
    );

    card.append(
      element('span', metric.label, 'statistics-label'),
      element('strong', metric.value, 'statistics-value')
    );

    grid.append(card);
  }

  const progressLabel = element(
    'p',
    `Решено и закрыто: ${statistics.completed} из ${statistics.total}`,
    'statistics-progress-label'
  );

  const progress = element('progress');

  progress.max = 100;
  progress.value = statistics.completionRate;
  progress.className = 'statistics-progress';

  progress.setAttribute(
    'aria-label',
    'Доля решённых и закрытых обращений'
  );

  container.replaceChildren(
    heading,
    grid,
    progressLabel,
    progress
  );
}
