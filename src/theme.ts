type Theme = 'light' | 'dark';

export function bindThemeButtons(buttons: Record<Theme, HTMLButtonElement>): void {
  const root = document.documentElement;
  const systemTheme = matchMedia('(prefers-color-scheme: dark)');

  function updateButtons(): void {
    const activeTheme = root.dataset.theme ?? (systemTheme.matches ? 'dark' : 'light');
    buttons.light.ariaPressed = String(activeTheme === 'light');
    buttons.dark.ariaPressed = String(activeTheme === 'dark');
  }

  function selectTheme(theme: Theme): void {
    root.dataset.theme = theme;
    try {
      localStorage.setItem('help-desk.theme', theme);
    } catch {
      // Тема применится к текущей странице даже при запрете записи.
    }
    updateButtons();
  }

  buttons.light.addEventListener('click', () => selectTheme('light'));
  buttons.dark.addEventListener('click', () => selectTheme('dark'));
  systemTheme.addEventListener('change', updateButtons);
  updateButtons();
}
