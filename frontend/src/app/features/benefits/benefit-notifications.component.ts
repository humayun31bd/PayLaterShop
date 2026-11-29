import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BenefitsService, BenefitNotification, apiError } from '../../core/services/benefits.service';

/** Requirement 8: approval, calculation, cancellation (and other) notifications. */
@Component({
  selector: 'app-benefit-notifications',
  imports: [RouterLink],
  styleUrls: ['./benefits.scss'],
  template: `
  <div class="bn-page">
    <div class="bn-toolbar">
      <div><h1>Notifications</h1><p>Messages sent to employees and approvers about loans and leave applications. Employees with an email address also receive them by email when SMTP is set up.</p></div>
      <div class="bn-actions">
        <label class="bn-btn"><input type="checkbox" [checked]="unreadOnly()" (change)="toggleUnread()" /> Unread only</label>
        <button type="button" class="bn-btn" (click)="markAll()"><i class="pi pi-check" aria-hidden="true"></i> Mark all read</button>
      </div>
    </div>
    @if (error()) { <div class="bn-alert error" role="alert">{{ error() }}</div> }
    <div class="bn-table-wrap"><table class="bn-table">
      <thead><tr><th>When</th><th>Type</th><th>Title</th><th>Message</th><th>Channel</th><th></th></tr></thead>
      <tbody>@for (n of items(); track n.id) {
        <tr [style.font-weight]="n.is_read ? 'normal' : '600'">
          <td class="muted">{{ n.created_at.slice(0, 16).replace('T', ' ') }}</td>
          <td><span [class]="'bn-badge ' + badge(n.type)">{{ n.type.replace('LOAN_', '').replaceAll('_', ' ') }}</span></td>
          <td>{{ n.title }}</td><td>{{ n.message }}</td>
          <td>{{ n.channel }}{{ n.email_status ? ' (' + n.email_status + ')' : '' }}</td>
          <td>@if (n.loan_id) { @if (n.type.startsWith('LEAVE_')) { <a routerLink="/hr/leaves">Open leave</a> } @else { <a [routerLink]="['/benefits/loans', n.loan_id]">Open loan</a> } }</td>
        </tr>
      } @empty { <tr><td colspan="6" class="bn-empty">No notifications.</td></tr> }</tbody>
    </table></div>
  </div>
  `,
})
export class BenefitNotificationsComponent implements OnInit {
  private api = inject(BenefitsService);
  items = signal<BenefitNotification[]>([]);
  unreadOnly = signal(false);
  error = signal<string | null>(null);

  ngOnInit() { this.load(); }
  load() { this.api.notifications({ unread: this.unreadOnly() }).subscribe({ next: n => this.items.set(n), error: e => this.error.set(apiError(e)) }); }
  toggleUnread() { this.unreadOnly.update(v => !v); this.load(); }
  markAll() { this.api.markRead('ALL').subscribe({ next: () => this.load(), error: e => this.error.set(apiError(e)) }); }
  badge(t: string) {
    if (/APPROVED|SETTLED/.test(t)) return 'PAID';
    if (/REJECTED|CANCELLED/.test(t)) return 'CANCELLED';
    if (/DISBURSED/.test(t)) return 'DISBURSED';
    return 'PENDING';
  }
}
