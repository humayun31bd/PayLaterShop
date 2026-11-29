import { Injectable, signal, effect } from '@angular/core';

export type AppThemeMode = 'light' | 'dark';

/**
 * App-wide light / dark theme (sidebar, top bar and every page).
 * - Sets `app-dark` on <html> (our CSS) and `dark` (PrimeNG darkModeSelector) when dark.
 * - Pages can still flip it from their own toggle: they all share this one signal.
 * - Remembers the choice; first visit follows the device setting.
 */
@Injectable({ providedIn: 'root' })
export class AppThemeService {
  private static readonly KEY = 'erp.theme';
  private static readonly LEGACY_KEY = 'erp.recruitment.theme';
  readonly mode = signal<AppThemeMode>(AppThemeService.initial());
  readonly dark = () => this.mode() === 'dark';

  constructor() {
    effect(() => this.apply(this.mode()));
  }

  toggle(): void { this.set(this.dark() ? 'light' : 'dark'); }

  set(mode: AppThemeMode): void {
    this.mode.set(mode);
    try { localStorage.setItem(AppThemeService.KEY, mode); localStorage.setItem(AppThemeService.LEGACY_KEY, mode); } catch { /* private mode */ }
  }

  private apply(mode: AppThemeMode): void {
    if (typeof document === 'undefined') return;
    const html = document.documentElement;
    const d = mode === 'dark';
    html.classList.toggle('app-dark', d);
    html.classList.toggle('dark', d);
    html.style.colorScheme = d ? 'dark' : 'light';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', d ? '#0e1420' : '#ffffff');
  }

  private static initial(): AppThemeMode {
    try {
      const v = localStorage.getItem(AppThemeService.KEY) || localStorage.getItem(AppThemeService.LEGACY_KEY);
      if (v === 'dark' || v === 'light') return v;
    } catch { /* ignore */ }
    try { return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch { return 'light'; }
  }
}
