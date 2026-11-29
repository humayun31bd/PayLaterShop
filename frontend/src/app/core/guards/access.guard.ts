import { inject } from '@angular/core';
import { CanActivateChildFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { AccessService } from '../services/access.service';
import { MainLayoutComponent } from '../../layout/main-layout/main-layout.component';

const MENU_ROUTES = MainLayoutComponent.MENU.flatMap(g => g.children.map(c => c.route));

/** Blocks typed URLs for pages the signed-in user was not granted (Settings > Users > Menu Access). */
export const accessGuard: CanActivateChildFn = (_route, state) => {
  const access = inject(AccessService);
  const router = inject(Router);
  return access.load().pipe(
    map(() => access.canSee(state.url, MENU_ROUTES) ? true : router.createUrlTree([access.home()]))
  );
};
