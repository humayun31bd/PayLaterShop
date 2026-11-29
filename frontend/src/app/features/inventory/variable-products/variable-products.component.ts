import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { InventoryOpsService, VariableTemplate } from '../../../core/services/inventory-ops.service';

@Component({
  selector: 'app-variable-products',
  imports: [FormsModule, RouterLink],
  template: `
<div class="p-6 space-y-5">
  @if (toast(); as t) {
    <div role="status" class="fixed top-4 right-4 z-50 rounded-lg px-4 py-2 text-white shadow-lg"
         [class.bg-green-700]="t.type === 'success'" [class.bg-red-700]="t.type === 'error'">{{ t.text }}</div>
  }
  <header class="flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-3">
      <div class="h-11 w-11 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center"><i class="pi pi-palette" aria-hidden="true"></i></div>
      <div>
        <div class="flex items-center gap-2 text-sm">
          <a routerLink="/inventory" class="text-slate-500 hover:underline">Inventory</a><span class="text-slate-400">/</span>
          <h1 class="text-xl font-bold text-slate-800">Variable Settings</h1>
        </div>
        <p class="text-xs text-slate-500">إعدادات المتغيرات</p>
      </div>
    </div>
    <div class="flex gap-2">
      <button type="button" class="rounded-lg border px-3 py-2 text-sm hover:bg-slate-50" (click)="load()" aria-label="Refresh"><i class="pi pi-refresh" aria-hidden="true"></i></button>
      <button type="button" class="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700" (click)="openDialog(null)">
        <i class="pi pi-plus" aria-hidden="true"></i> Add Variable</button>
    </div>
  </header>

  @if (loading()) {
    <div class="py-16 text-center text-slate-500">Loading variables...</div>
  } @else if (error()) {
    <div class="rounded-lg bg-red-50 p-4 text-red-700">{{ error() }} <button type="button" class="underline" (click)="load()">Retry</button></div>
  } @else if (variables().length === 0) {
    <div class="py-16 text-center">
      <div class="mx-auto flex h-28 w-28 items-center justify-center rounded-full bg-blue-50"><i class="pi pi-palette text-5xl text-blue-300" aria-hidden="true"></i></div>
      <h2 class="mt-6 text-2xl font-bold text-slate-800">No Product Variables</h2>
      <p class="mt-2 text-slate-600">Create variants like Size or Color to customize your inventory.</p>
      <button type="button" class="mt-8 rounded-full bg-blue-600 px-6 py-3 font-semibold text-white" (click)="openDialog(null)">
        <i class="pi pi-plus" aria-hidden="true"></i> Add First Variable</button>
    </div>
  } @else {
    <ul class="space-y-3">
      @for (v of variables(); track v.id) {
        <li class="flex items-center justify-between rounded-xl border bg-white px-5 py-4">
          <div>
            <div class="font-bold text-slate-800">{{ v.name }}</div>
            <div class="mt-1 flex flex-wrap gap-1">
              @for (val of v.values; track val.id) {
                <span class="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{{ val.value }}</span>
              }
            </div>
          </div>
          <div class="flex gap-3">
            <button type="button" class="text-blue-600" (click)="openDialog(v)" [attr.aria-label]="'Edit ' + v.name"><i class="pi pi-pencil" aria-hidden="true"></i></button>
            <button type="button" class="text-red-600" (click)="deleting.set(v)" [attr.aria-label]="'Delete ' + v.name"><i class="pi pi-trash" aria-hidden="true"></i></button>
          </div>
        </li>
      }
    </ul>
  }

  @if (dialogOpen()) {
    <div class="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="var-dlg-title">
      <div class="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <h2 id="var-dlg-title" class="mb-4 text-lg font-bold">{{ editing() ? 'Edit Variable' : 'Add Variable' }}</h2>
        <label class="block text-sm">Name (e.g., Size)
          <input class="mt-1 w-full rounded-lg border px-3 py-2" [ngModel]="name()" (ngModelChange)="name.set($event)" /></label>
        <label class="mt-4 block text-sm">Values (comma separated)
          <textarea rows="3" class="mt-1 w-full rounded-lg border px-3 py-2" placeholder="Small, Medium, Large"
                    [ngModel]="valuesText()" (ngModelChange)="valuesText.set($event)"></textarea></label>
        <div class="mt-6 flex justify-end gap-2">
          <button type="button" class="rounded-lg px-4 py-2 text-slate-600" (click)="dialogOpen.set(false)">Cancel</button>
          <button type="button" class="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-50" [disabled]="saving()" (click)="save()">Save</button>
        </div>
      </div>
    </div>
  }

  @if (deleting(); as d) {
    <div class="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" role="alertdialog" aria-modal="true" aria-labelledby="var-del-title">
      <div class="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <h2 id="var-del-title" class="text-lg font-bold">Delete Variable</h2>
        <p class="mt-2 text-sm text-slate-600">Are you sure you want to delete "{{ d.name }}"?</p>
        <div class="mt-6 flex justify-end gap-2">
          <button type="button" class="rounded-lg px-4 py-2 text-slate-600" (click)="deleting.set(null)">Cancel</button>
          <button type="button" class="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white" (click)="confirmDelete(d)">Delete</button>
        </div>
      </div>
    </div>
  }
</div>
  `
})
export class VariableProductsComponent implements OnInit {
  private api = inject(InventoryOpsService);

  variables = signal<VariableTemplate[]>([]);
  loading = signal(false);
  error = signal<string | null>(null);
  toast = signal<{ text: string; type: 'success' | 'error' } | null>(null);

  dialogOpen = signal(false);
  editing = signal<VariableTemplate | null>(null);
  name = signal('');
  valuesText = signal('');
  saving = signal(false);
  deleting = signal<VariableTemplate | null>(null);

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.getVariables().subscribe({
      next: l => { this.variables.set(l); this.loading.set(false); },
      error: () => { this.error.set('Failed to load variables'); this.loading.set(false); }
    });
  }

  openDialog(v: VariableTemplate | null): void {
    this.editing.set(v);
    this.name.set(v?.name ?? '');
    this.valuesText.set(v ? v.values.map(x => x.value).join(', ') : '');
    this.dialogOpen.set(true);
  }

  save(): void {
    const name = this.name().trim();
    const values = this.valuesText().split(',').map(s => s.trim()).filter(Boolean);
    if (!name || values.length === 0) return;
    const edit = this.editing();
    this.saving.set(true);
    const req = edit ? this.api.updateVariable(edit.id, name, values) : this.api.createVariable(name, values);
    req.subscribe({
      next: () => { this.saving.set(false); this.dialogOpen.set(false); this.showToast('Variable saved', 'success'); this.load(); },
      error: () => { this.saving.set(false); this.showToast('Failed to save variable', 'error'); }
    });
  }

  confirmDelete(v: VariableTemplate): void {
    this.api.deleteVariable(v.id).subscribe({
      next: () => { this.deleting.set(null); this.variables.update(l => l.filter(x => x.id !== v.id)); this.showToast('Variable deleted', 'success'); },
      error: () => this.showToast('Failed to delete variable', 'error')
    });
  }

  private showToast(text: string, type: 'success' | 'error'): void {
    this.toast.set({ text, type });
    setTimeout(() => { if (this.toast()?.text === text) this.toast.set(null); }, 3500);
  }
}
