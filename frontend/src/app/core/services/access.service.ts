import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, map, of, shareReplay, tap } from 'rxjs';

export interface AccessResponse {
  success: boolean;
  role: string;
  /** true = full access (admins, or users with no restriction set). */
  all: boolean;
  /** Sidebar routes this user may open when `all` is false. */
  routes: string[];
}

/** Always open to every signed-in user, whatever their menu access. */
export const ALWAYS_ALLOWED = ['/my', '/profile', '/help'];

/**
 * User-wise menu access. The server decides (GET /auth/access); this service hides
 * sidebar items and blocks typed URLs for pages the user was not granted.
 */
@Injectable({ providedIn: 'root' })
export class AccessService {
  private http = inject(HttpClient);
  readonly all = signal(true);
  readonly routes = signal<string[]>([]);
  readonly role = signal('');
  readonly loaded = signal(false);
  private set = computed(() => new Set([...this.routes(), ...ALWAYS_ALLOWED]));
  private inflight?: Observable<boolean>;

  load(force = false): Observable<boolean> {
    if (this.loaded() && !force) return of(true);
    if (this.inflight && !force) return this.inflight;
    this.inflight = this.http.get<AccessResponse>('/auth/access').pipe(
      tap(res => {
        this.all.set(!!res?.all);
        this.routes.set(Array.isArray(res?.routes) ? res.routes : []);
        this.role.set(res?.role || '');
        this.loaded.set(true);
        this.inflight = undefined;
      }),
      map(() => true),
      catchError(() => {
        // Fail closed: if access cannot be read, only Self-Service is open. Retried on the next navigation.
        this.inflight = undefined;
        return of(true);
      }),
      shareReplay(1)
    );
    return this.inflight;
  }

  reset() {
    this.all.set(true);
    this.routes.set([]);
    this.role.set('');
    this.loaded.set(false);
    this.inflight = undefined;
  }

  /**
   * A URL is allowed when its best-matching menu route (longest prefix) was granted.
   */
  canSee(url: string, menuRoutes: string[] = this.menuRoutes): boolean {
    const path = url.split(/[?#]/)[0] || '/';
    if (ALWAYS_ALLOWED.some(r => path === r || path.startsWith(r + '/'))) return true;
    if (!this.loaded()) return false; // hide menus until known (no flash of admin menus)
    if (this.all()) return true;
    const granted = this.set();
    if (granted.has(path)) return true;
    const owner = this.bestMatch(path, [...menuRoutes, ...ALWAYS_ALLOWED]);
    // Pages under no menu item are blocked for restricted users (safe default).
    return !!owner && granted.has(owner);
  }

  /** Every route shown in the sidebar; registered by the layout. */
  menuRoutes: string[] = [];

  /** First page a restricted user should land on. */
  home(): string {
    if (!this.loaded()) return '/my';
    if (this.all()) return '/dashboard';
    return this.routes().includes('/dashboard') ? '/dashboard' : '/my';
  }

  private bestMatch(path: string, routes: string[]): string | null {
    let best: string | null = null;
    for (const r of routes) {
      if (path === r || path.startsWith(r + '/')) {
        if (!best || r.length > best.length) best = r;
      }
    }
    return best;
  }
}
