import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { InvoicesService } from '../../core/services/invoices.service';
import { Invoice } from '../../core/models/invoice.models';
import { PaymentGateway, PaymentsService } from '../../core/services/payments.service';
import { TenantSettingsService } from '../../core/services/tenant-settings.service';

interface GeneratedLink { invoiceId: string; invoiceNumber: string; buyerName: string; amount: number; gateway: PaymentGateway; url: string; createdAt: string }

const STORE_KEY = 'erp.paymentLinks';

/**
 * Payment History & Links. Flutter was a stub; this screen lists invoices with their
 * payment status and lets the user generate checkout links via POST /payments/link.
 * Generated links are kept locally (no backend listing endpoint yet).
 */
@Component({
  selector: 'app-payment-history',
  imports: [DecimalPipe, DatePipe],
  template: `
    <div class="p-4 md:p-6 space-y-5">
      <header>
        <h1 class="text-2xl font-bold text-gray-900">Payment History</h1>
        <p class="text-sm text-gray-600">All generated payment links and their statuses. Payment confirmations arrive via gateway webhooks.</p>
      </header>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div class="bg-white rounded-xl border border-gray-200 p-4"><p class="text-sm text-gray-600">Unpaid invoices</p><p class="text-2xl font-bold">{{ stats().unpaid }}</p></div>
        <div class="bg-white rounded-xl border border-gray-200 p-4"><p class="text-sm text-gray-600">Outstanding</p><p class="text-2xl font-bold text-orange-800">{{ tenantSettings.currencySymbol() }} {{ stats().outstanding | number: '1.2-2' }}</p></div>
        <div class="bg-white rounded-xl border border-gray-200 p-4"><p class="text-sm text-gray-600">Links generated</p><p class="text-2xl font-bold text-blue-800">{{ links().length }}</p></div>
      </div>

      <section class="bg-white rounded-xl border border-gray-200" aria-labelledby="ph-inv">
        <div class="flex flex-wrap items-center gap-3 p-4 border-b border-gray-100">
          <h2 id="ph-inv" class="font-bold text-lg flex-1">Invoices</h2>
          <label class="text-sm" for="ph-filter">Status</label>
          <select id="ph-filter" class="border border-gray-300 rounded-lg px-2 py-1.5 text-sm" [value]="filter()" (change)="filter.set($any($event.target).value)">
            <option value="ALL">All</option><option value="UNPAID">Unpaid</option><option value="PARTIAL">Partial</option><option value="PAID">Paid</option>
          </select>
          <label class="text-sm" for="ph-gw">Gateway</label>
          <select id="ph-gw" class="border border-gray-300 rounded-lg px-2 py-1.5 text-sm" [value]="gateway()" (change)="gateway.set($any($event.target).value)">
            <option value="MOYASAR">Moyasar</option><option value="PAYTABS">PayTabs</option><option value="HYPERPAY">HyperPay</option><option value="TAP">Tap</option>
          </select>
          <input type="search" aria-label="Search invoices" placeholder="Search invoice / buyer" class="border border-gray-300 rounded-lg px-3 py-1.5 text-sm"
            [value]="q()" (input)="q.set($any($event.target).value)" />
        </div>
        @if (loading()) {
          <p class="p-6 text-center text-gray-600">Loading invoices...</p>
        } @else {
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="bg-gray-50"><tr>
                <th class="p-2 text-start">Invoice</th><th class="p-2 text-start">Date</th><th class="p-2 text-start">Buyer</th>
                <th class="p-2 text-end">Amount</th><th class="p-2 text-start">Status</th><th class="p-2 text-end">Action</th>
              </tr></thead>
              <tbody>
                @for (inv of filtered(); track inv.id) {
                  <tr class="border-t border-gray-100">
                    <td class="p-2 font-medium">{{ inv.invoiceNumber }}</td>
                    <td class="p-2">{{ inv.issueDatetime | date: 'yyyy-MM-dd' }}</td>
                    <td class="p-2">{{ inv.buyerName || 'N/A' }}</td>
                    <td class="p-2 text-end">{{ tenantSettings.currencySymbol() }} {{ +inv.totalAmount | number: '1.2-2' }}</td>
                    <td class="p-2"><span class="px-2 py-0.5 rounded-full text-xs font-bold"
                      [class.bg-green-100]="inv.paymentStatus === 'PAID'" [class.text-green-800]="inv.paymentStatus === 'PAID'"
                      [class.bg-amber-100]="inv.paymentStatus !== 'PAID'" [class.text-amber-900]="inv.paymentStatus !== 'PAID'">{{ inv.paymentStatus || 'UNPAID' }}</span></td>
                    <td class="p-2 text-end">
                      @if (inv.paymentStatus !== 'PAID') {
                        <button type="button" class="px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold disabled:opacity-60"
                          [disabled]="busyId() === inv.id" (click)="generate(inv)">
                          {{ busyId() === inv.id ? 'Generating...' : 'Generate link' }}
                        </button>
                      }
                    </td>
                  </tr>
                } @empty {
                  <tr><td colspan="6" class="p-6 text-center text-gray-600">No invoices found.</td></tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>

      <section class="bg-white rounded-xl border border-gray-200" aria-labelledby="ph-links">
        <div class="flex items-center p-4 border-b border-gray-100">
          <h2 id="ph-links" class="font-bold text-lg flex-1">Generated payment links</h2>
          @if (links().length) {
            <button type="button" class="text-sm text-red-700 hover:underline" (click)="clearLinks()">Clear history</button>
          }
        </div>
        <ul class="divide-y divide-gray-100">
          @for (l of links(); track l.url + l.createdAt) {
            <li class="p-4 flex flex-wrap items-center gap-3">
              <div class="flex-1 min-w-[200px]">
                <p class="font-semibold">{{ l.invoiceNumber }} · {{ l.buyerName }} · {{ tenantSettings.currencySymbol() }} {{ l.amount | number: '1.2-2' }}</p>
                <p class="text-xs text-gray-600">{{ l.gateway }} · {{ l.createdAt | date: 'medium' }}</p>
                <a [href]="l.url" target="_blank" rel="noopener" class="text-sm text-blue-800 underline break-all">{{ l.url }}</a>
              </div>
              <button type="button" class="px-3 py-1.5 rounded-lg border border-gray-300 text-xs" (click)="copy(l.url)">Copy</button>
            </li>
          } @empty {
            <li class="p-6 text-center text-gray-600">No payment links generated yet.</li>
          }
        </ul>
      </section>

      @if (toast()) {
        <div class="fixed bottom-6 inset-x-0 mx-auto w-fit px-4 py-3 rounded-lg shadow-lg bg-gray-800 text-white z-50" role="status" aria-live="polite">{{ toast() }}</div>
      }
    </div>
  `,
})
export class PaymentHistoryComponent {
  private invoicesApi = inject(InvoicesService);
  private payments = inject(PaymentsService);
  tenantSettings = inject(TenantSettingsService);

  invoices = signal<Invoice[]>([]);
  loading = signal(true);
  filter = signal<'ALL' | 'UNPAID' | 'PARTIAL' | 'PAID'>('ALL');
  gateway = signal<PaymentGateway>('MOYASAR');
  q = signal('');
  busyId = signal<string | null>(null);
  links = signal<GeneratedLink[]>(loadLinks());
  toast = signal<string | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;

  filtered = computed(() => {
    const f = this.filter();
    const q = this.q().trim().toLowerCase();
    return this.invoices().filter((i) =>
      (f === 'ALL' || (i.paymentStatus || 'UNPAID') === f) &&
      (!q || `${i.invoiceNumber} ${i.buyerName ?? ''}`.toLowerCase().includes(q)));
  });
  stats = computed(() => {
    const unpaid = this.invoices().filter((i) => i.paymentStatus !== 'PAID');
    return { unpaid: unpaid.length, outstanding: unpaid.reduce((s, i) => s + (Number(i.totalAmount) || 0), 0) };
  });

  constructor() {
    this.invoicesApi.getInvoices().subscribe((list) => { this.invoices.set(list); this.loading.set(false); });
  }

  generate(inv: Invoice): void {
    this.busyId.set(inv.id);
    this.payments.generateLink(inv.id, this.gateway()).subscribe({
      next: (r) => {
        this.busyId.set(null);
        if (!r.success || !r.paymentUrl) { this.flash(r.error ?? 'Failed to generate link'); return; }
        const link: GeneratedLink = {
          invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, buyerName: inv.buyerName || 'N/A',
          amount: Number(inv.totalAmount) || 0, gateway: this.gateway(), url: r.paymentUrl, createdAt: new Date().toISOString(),
        };
        this.links.update((l) => [link, ...l]);
        saveLinks(this.links());
        this.flash('Payment link generated');
      },
      error: (e: unknown) => {
        this.busyId.set(null);
        this.flash(e instanceof HttpErrorResponse ? ((e.error as { error?: string } | null)?.error ?? e.message) : 'Failed to generate link');
      },
    });
  }

  copy(url: string): void {
    navigator.clipboard?.writeText(url).then(() => this.flash('Link copied'), () => this.flash('Copy failed'));
  }

  clearLinks(): void { this.links.set([]); saveLinks([]); }

  private flash(t: string): void {
    clearTimeout(this.timer);
    this.toast.set(t);
    this.timer = setTimeout(() => this.toast.set(null), 2500);
  }
}

function loadLinks(): GeneratedLink[] {
  try { const v = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function saveLinks(l: GeneratedLink[]): void {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(l.slice(0, 200))); } catch { /* ignore quota */ }
}
