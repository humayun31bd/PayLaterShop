import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin, of, catchError, map } from 'rxjs';
import { InventoryOpsService, UnitItem, parseCsv } from '../../../core/services/inventory-ops.service';

interface UnitEntryRow { name: string; shortName: string; baseUnit: boolean; }

@Component({
  selector: 'app-units',
  imports: [FormsModule, RouterLink],
  template: `
<div class="p-6 space-y-5">
  @if (toast(); as t) {
    <div role="status" class="fixed top-4 right-4 z-50 rounded-lg px-4 py-2 text-white shadow-lg"
         [class.bg-green-700]="t.type === 'success'" [class.bg-red-700]="t.type === 'error'" [class.bg-slate-700]="t.type === 'info'">{{ t.text }}</div>
  }

  <header class="flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-3">
      <div class="h-11 w-11 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center"><i class="pi pi-sliders-h" aria-hidden="true"></i></div>
      <div>
        <div class="flex items-center gap-2 text-sm">
          <a routerLink="/inventory" class="text-slate-500 hover:underline">Inventory</a><span class="text-slate-400">/</span>
          <h1 class="text-xl font-bold text-slate-800">Units</h1>
          <span class="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{{ units().length }}</span>
        </div>
        <p class="text-xs text-slate-500">وحدات القياس</p>
      </div>
    </div>
    <div class="flex items-center gap-2">
      <button type="button" class="rounded-lg border px-3 py-2 text-sm hover:bg-slate-50" (click)="downloadTemplate()" title="Download CSV template">
        <i class="pi pi-download" aria-hidden="true"></i> Template</button>
      <label class="cursor-pointer rounded-lg border px-3 py-2 text-sm hover:bg-slate-50" title="Import from CSV">
        <i class="pi pi-upload" aria-hidden="true"></i> Import CSV
        <input type="file" accept=".csv" class="sr-only" (change)="importCsv($event)" />
      </label>
      <button type="button" class="rounded-lg border px-3 py-2 text-sm hover:bg-slate-50" (click)="load()" aria-label="Refresh"><i class="pi pi-refresh" aria-hidden="true"></i></button>
      <button type="button" class="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700" (click)="openCreate()">
        <i class="pi pi-plus" aria-hidden="true"></i> Add Unit</button>
    </div>
  </header>

  <div class="relative">
    <label for="unit-search" class="sr-only">Search units</label>
    <input id="unit-search" type="text" class="w-full rounded-xl border px-4 py-3 shadow-sm" placeholder="Search units..."
           [ngModel]="search()" (ngModelChange)="search.set($event)" />
    @if (search()) {
      <button type="button" class="absolute right-3 top-3 text-slate-400" (click)="search.set('')" aria-label="Clear search"><i class="pi pi-times" aria-hidden="true"></i></button>
    }
  </div>

  @if (loading()) {
    <div class="py-16 text-center text-slate-500">Loading units...</div>
  } @else if (error()) {
    <div class="rounded-lg bg-red-50 p-4 text-red-700">{{ error() }} <button type="button" class="underline" (click)="load()">Retry</button></div>
  } @else if (filtered().length === 0) {
    <div class="py-16 text-center text-slate-500">
      <i class="pi pi-sliders-h text-5xl text-slate-300" aria-hidden="true"></i>
      <p class="mt-3 text-lg">{{ search() ? 'No results for "' + search() + '"' : 'No units found.' }}</p>
    </div>
  } @else {
    <div class="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      @for (u of filtered(); track u.id) {
        <div class="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-100">
          <div class="flex h-20 items-center justify-center bg-gradient-to-br from-teal-50 to-teal-100"><i class="pi pi-sliders-h text-3xl text-teal-600" aria-hidden="true"></i></div>
          <div class="space-y-1 p-4">
            <div class="truncate font-extrabold text-slate-800">{{ u.name }}</div>
            <div class="text-sm font-bold text-slate-500">{{ u.shortName }}</div>
            <div class="flex items-center justify-between pt-2">
              <span class="rounded-md px-2 py-0.5 text-[10px] font-bold"
                    [class]="u.baseUnit ? 'bg-green-100 text-green-700' : 'bg-orange-100 text-orange-700'">{{ u.baseUnit ? 'Base Unit' : 'Derived Unit' }}</span>
              <div class="flex gap-3">
                <button type="button" class="text-blue-500" (click)="openEdit(u)" [attr.aria-label]="'Edit ' + u.name"><i class="pi pi-pencil" aria-hidden="true"></i></button>
                <button type="button" class="text-red-500" (click)="deleting.set(u)" [attr.aria-label]="'Delete ' + u.name"><i class="pi pi-trash" aria-hidden="true"></i></button>
              </div>
            </div>
          </div>
        </div>
      }
    </div>
  }

  @if (dialogOpen()) {
    <div class="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="unit-dlg-title">
      <div class="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl">
        <h2 id="unit-dlg-title" class="mb-4 text-lg font-bold">{{ editing() ? 'Edit Unit' : 'Add Units' }}</h2>
        @if (editing()) {
          <div class="space-y-3">
            <label class="block text-sm">Name (e.g. Kilogram)
              <input class="mt-1 w-full rounded-lg border px-3 py-2" [ngModel]="editName()" (ngModelChange)="editName.set($event)" /></label>
            <label class="block text-sm">Short Name (e.g. kg)
              <input class="mt-1 w-full rounded-lg border px-3 py-2" [ngModel]="editShort()" (ngModelChange)="editShort.set($event)" /></label>
            <label class="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
              <input type="checkbox" [ngModel]="editBase()" (ngModelChange)="editBase.set($event)" /> Is Base Unit</label>
          </div>
        } @else {
          <div class="max-h-[50vh] space-y-2 overflow-auto">
            @for (row of entries(); track $index; let i = $index) {
              <div class="flex items-center gap-2">
                <input class="flex-[3] rounded-lg border px-3 py-2 text-sm" placeholder="Name" [attr.aria-label]="'Name row ' + (i + 1)"
                       [ngModel]="row.name" (ngModelChange)="patchEntry(i, { name: $event })" />
                <input class="flex-[2] rounded-lg border px-3 py-2 text-sm" placeholder="Short" [attr.aria-label]="'Short name row ' + (i + 1)"
                       [ngModel]="row.shortName" (ngModelChange)="patchEntry(i, { shortName: $event })" />
                <label class="flex items-center gap-1 text-xs font-bold">Base?
                  <input type="checkbox" [ngModel]="row.baseUnit" (ngModelChange)="patchEntry(i, { baseUnit: $event })" /></label>
                @if (entries().length > 1) {
                  <button type="button" class="text-red-500" (click)="removeEntry(i)" aria-label="Remove row"><i class="pi pi-minus-circle" aria-hidden="true"></i></button>
                } @else { <span class="w-4"></span> }
              </div>
            }
          </div>
          <button type="button" class="mt-3 text-sm text-blue-600" (click)="addEntry()"><i class="pi pi-plus" aria-hidden="true"></i> Add Another Unit</button>
        }
        <div class="mt-6 flex justify-end gap-2">
          <button type="button" class="rounded-lg px-4 py-2 text-slate-600" (click)="closeDialog()">Cancel</button>
          <button type="button" class="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-50" [disabled]="saving()" (click)="save()">{{ saving() ? 'Saving...' : 'Save' }}</button>
        </div>
      </div>
    </div>
  }

  @if (deleting(); as d) {
    <div class="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" role="alertdialog" aria-modal="true" aria-labelledby="unit-del-title">
      <div class="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <h2 id="unit-del-title" class="text-lg font-bold">Delete Unit</h2>
        <p class="mt-2 text-sm text-slate-600">Are you sure you want to delete "{{ d.name }}"? This action cannot be undone.</p>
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
export class UnitsComponent implements OnInit {
  private api = inject(InventoryOpsService);

  units = signal<UnitItem[]>([]);
  loading = signal(false);
  error = signal<string | null>(null);
  search = signal('');
  toast = signal<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  dialogOpen = signal(false);
  editing = signal<UnitItem | null>(null);
  editName = signal('');
  editShort = signal('');
  editBase = signal(true);
  entries = signal<UnitEntryRow[]>([{ name: '', shortName: '', baseUnit: true }]);
  saving = signal(false);
  deleting = signal<UnitItem | null>(null);

  filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    return this.units().filter(u => !q || u.name.toLowerCase().includes(q) || u.shortName.toLowerCase().includes(q));
  });

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.getUnits().subscribe({
      next: list => { this.units.set(list); this.loading.set(false); },
      error: () => { this.error.set('Failed to load units'); this.loading.set(false); }
    });
  }

  openCreate(): void {
    this.editing.set(null);
    this.entries.set([{ name: '', shortName: '', baseUnit: true }]);
    this.dialogOpen.set(true);
  }

  openEdit(u: UnitItem): void {
    this.editing.set(u);
    this.editName.set(u.name);
    this.editShort.set(u.shortName);
    this.editBase.set(u.baseUnit ?? true);
    this.dialogOpen.set(true);
  }

  closeDialog(): void { this.dialogOpen.set(false); }
  addEntry(): void { this.entries.update(r => [...r, { name: '', shortName: '', baseUnit: true }]); }
  removeEntry(i: number): void { this.entries.update(r => r.filter((_, idx) => idx !== i)); }
  patchEntry(i: number, patch: Partial<UnitEntryRow>): void {
    this.entries.update(r => r.map((row, idx) => (idx === i ? { ...row, ...patch } : row)));
  }

  save(): void {
    const edit = this.editing();
    if (edit) {
      const name = this.editName().trim();
      const shortName = this.editShort().trim();
      if (!name || !shortName) return;
      this.saving.set(true);
      this.api.updateUnit(edit.id, { name, shortName, baseUnit: this.editBase() }).subscribe({
        next: () => { this.saving.set(false); this.dialogOpen.set(false); this.showToast('Unit updated', 'success'); this.load(); },
        error: () => { this.saving.set(false); this.showToast('Failed to save unit.', 'error'); }
      });
      return;
    }
    const rows = this.entries().map(r => ({ name: r.name.trim(), shortName: r.shortName.trim(), baseUnit: r.baseUnit }))
      .filter(r => r.name && r.shortName);
    if (rows.length === 0) return;
    this.saving.set(true);
    forkJoin(rows.map(r => this.api.createUnit(r).pipe(map(() => true), catchError(() => of(false))))).subscribe(results => {
      this.saving.set(false);
      this.load();
      if (results.every(Boolean)) {
        this.dialogOpen.set(false);
        this.showToast(`Saved ${results.length} unit(s)`, 'success');
      } else {
        this.showToast('Failed to save some/all units. Check if they already exist.', 'error');
      }
    });
  }

  confirmDelete(u: UnitItem): void {
    this.api.deleteUnit(u.id).subscribe({
      next: () => { this.deleting.set(null); this.units.update(l => l.filter(x => x.id !== u.id)); this.showToast('Unit deleted', 'success'); },
      error: () => this.showToast('Failed to delete unit', 'error')
    });
  }

  downloadTemplate(): void {
    const blob = new Blob(['Name,Short Name,Base Unit\nKilogram,kg,true\nDozen,dz,false\n'], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'units_template.csv'; a.click();
    URL.revokeObjectURL(url);
    this.showToast('CSV Format: Name, Short Name, Base Unit (true/false)', 'info');
  }

  importCsv(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    file.text().then(text => {
      const rows = parseCsv(text);
      if (rows.length <= 1) { this.showToast('CSV file is empty or invalid.', 'error'); return; }
      const payloads = rows.slice(1).filter(r => r.length >= 2)
        .map(r => ({ name: r[0].trim(), shortName: r[1].trim(), baseUnit: r.length > 2 ? r[2].trim().toLowerCase() === 'true' : true }))
        .filter(p => p.name && p.shortName);
      if (payloads.length === 0) { this.showToast('No valid rows found.', 'error'); return; }
      this.showToast('Importing units... Please wait.', 'info');
      forkJoin(payloads.map(p => this.api.createUnit(p).pipe(map(() => true), catchError(() => of(false))))).subscribe(res => {
        this.showToast(`Successfully imported ${res.filter(Boolean).length} units!`, 'success');
        this.load();
      });
    }).catch(e => this.showToast(`Error parsing CSV: ${e}`, 'error'));
  }

  private showToast(text: string, type: 'success' | 'error' | 'info'): void {
    this.toast.set({ text, type });
    setTimeout(() => { if (this.toast()?.text === text) this.toast.set(null); }, 3500);
  }
}
