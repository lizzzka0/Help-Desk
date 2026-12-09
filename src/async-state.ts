export type AsyncState<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; message: string };

export async function runAsync<T>(
  operation: () => Promise<T>,
  publish: (state: AsyncState<T>) => void,
): Promise<void> {
  publish({ status: 'loading' });
  let data: T;
  try {
    data = await operation();
  } catch (error) {
    publish({ status: 'error', message: error instanceof Error ? error.message : 'Неизвестная ошибка.' });
    return;
  }
  publish({ status: 'success', data });
}
