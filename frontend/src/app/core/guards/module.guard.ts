import { inject } from '@angular/core';
import { CanActivateChildFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { ModuleService } from '../services/module.service';

/**
 * Blocks navigation to pages of a disabled module (e.g. typing /hr/payroll in the URL bar)
 * and sends the user to the dashboard with a hint. Core pages are always allowed.
 */
export const moduleGuard: CanActivateChildFn = (_route, state) => {
  const modules = inject(ModuleService);
  const router = inject(Router);
  return modules.load().pipe(
    map(() =>
      modules.isRouteEnabled(state.url)
        ? true
        : router.createUrlTree(['/dashboard'], { queryParams: { moduleDisabled: modules.moduleForRoute(state.url) } })
    )
  );
};
