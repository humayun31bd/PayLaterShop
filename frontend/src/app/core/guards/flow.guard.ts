import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { SettingsHubService } from '../services/settings-hub.service';

export type FlowLevel = 'SIMPLE' | 'NORMAL' | 'COMPLEX';

const RANK: Record<FlowLevel, number> = { SIMPLE: 1, NORMAL: 2, COMPLEX: 3 };

/**
 * Blocks navigation to pages that require a higher purchase flow than the tenant has
 * configured (e.g. typing /purchases/purchase-orders when the flow is SIMPLE or NORMAL).
 * Reads `data.minFlow` from the route config; routes without it are always allowed.
 */
export const flowGuard: CanActivateFn = (route) => {
  const hub = inject(SettingsHubService);
  const router = inject(Router);
  const minFlow = route.data?.['minFlow'] as FlowLevel | undefined;
  if (!minFlow) return true;
  return hub.loadPurchaseFlow().pipe(
    map(current => {
      const cur = (current || 'NORMAL') as FlowLevel;
      return RANK[cur] >= RANK[minFlow]
        ? true
        : router.createUrlTree(['/purchases'], { queryParams: { flowBlocked: minFlow } });
    })
  );
};
