import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { MessageService } from 'primeng/api';
import { CashBookService } from '../../core/services/cash-book.service';

/** Port of Flutter CashBookFormScreen: add a Cash In / Cash Out entry. */
@Component({
  selector: 'app-cash-book-form',
  imports: [ReactiveFormsModule, RouterLink, ButtonModule, InputTextModule, SelectModule],
  template: `
    <div class="p-4 mx-auto" style="max-width: 576px;">
      <div class="flex align-items-center gap-2" style="margin-bottom: 16px;">
        <a routerLink="/cash-book" style="color: #334155; text-decoration: none;" aria-label="Back to cash book">
          <i class="pi pi-arrow-left" aria-hidden="true"></i>
        </a>
        <h1 class="text-xl font-bold" style="margin: 0; color: var(--text-primary);">Add Cash Entry</h1>
      </div>

      <form [formGroup]="form" (ngSubmit)="submit()" class="flex flex-column gap-4">
        <div>
          <label for="cb-type" style="display: block; font-size: 0.8125rem; font-weight: 600; color: #334155; margin-bottom: 4px;">Entry Type</label>
          <p-select inputId="cb-type" formControlName="type" [options]="typeOptions" optionLabel="label" optionValue="value" styleClass="w-full" />
        </div>

        <div>
          <label for="cb-amount" style="display: block; font-size: 0.8125rem; font-weight: 600; color: #334155; margin-bottom: 4px;">Amount *</label>
          <input id="cb-amount" pInputText type="number" step="0.01" inputmode="decimal" formControlName="amount" class="w-full"
            [attr.aria-invalid]="showAmountError()" aria-describedby="cb-amount-err" />
          @if (showAmountError()) {
            <small id="cb-amount-err" style="color: #dc2626;">Required field</small>
          }
        </div>

        <div>
          <label for="cb-desc" style="display: block; font-size: 0.8125rem; font-weight: 600; color: #334155; margin-bottom: 4px;">Description</label>
          <input id="cb-desc" pInputText formControlName="description" class="w-full" />
        </div>

        <p-button type="submit" label="Save" styleClass="w-full mt-4" [loading]="saving()" [disabled]="saving()" />
      </form>
    </div>
  `,
})
export class CashBookFormComponent {
  private api = inject(CashBookService);
  private router = inject(Router);
  private toast = inject(MessageService);
  private fb = inject(FormBuilder);

  readonly saving = signal(false);
  readonly submitted = signal(false);

  readonly typeOptions = [
    { label: 'Cash In', value: 'IN' },
    { label: 'Cash Out', value: 'OUT' },
  ];

  readonly form = this.fb.nonNullable.group({
    type: ['IN' as 'IN' | 'OUT'],
    amount: ['', Validators.required],
    description: [''],
  });

  showAmountError(): boolean {
    const c = this.form.controls.amount;
    return c.invalid && (c.touched || this.submitted());
  }

  submit(): void {
    this.submitted.set(true);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    this.saving.set(true);
    this.api
      .createEntry({
        type: v.type,
        amount: String(v.amount),
        description: v.description ? v.description : null,
        entryDate: new Date().toISOString(),
      })
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.router.navigate(['/cash-book']);
        },
        error: (e: unknown) => {
          this.saving.set(false);
          const msg = (e as { error?: { error?: string } })?.error?.error ?? (e as Error)?.message ?? 'Unknown error';
          this.toast.add({ severity: 'error', summary: 'Error', detail: `Error: ${msg}` });
        },
      });
  }
}
