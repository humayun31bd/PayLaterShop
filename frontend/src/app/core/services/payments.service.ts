import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

export type PaymentGateway = 'MOYASAR' | 'PAYTABS' | 'HYPERPAY' | 'TAP';

export interface PaymentLinkResponse {
  success: boolean;
  paymentUrl?: string;
  error?: string;
}

/** Payment link generation: POST /api/v1/payments/link */
@Injectable({ providedIn: 'root' })
export class PaymentsService {
  private http = inject(HttpClient);

  generateLink(invoiceId: string, gateway: PaymentGateway = 'MOYASAR'): Observable<PaymentLinkResponse> {
    return this.http.post<PaymentLinkResponse>('/payments/link', { invoiceId, gateway });
  }
}
