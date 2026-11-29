import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { SelectModule } from 'primeng/select';
import { TagModule } from 'primeng/tag';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';

import { AccountingService } from '../../../core/services/accounting.service';
import {
  Account,
  AccountMapping,
  SystemMappingDefinition,
  SYSTEM_MAPPING_DEFINITIONS,
  AccountType
} from '../../../core/models/accounting.models';

@Component({
  selector: 'app-account-mapping',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ButtonModule,
    TableModule,
    SelectModule,
    TagModule,
    ToastModule
  ],
  providers: [MessageService],
  template: `
    <p-toast></p-toast>

    <div class="p-4 flex flex-column gap-4">
      <!-- Header -->
      <div class="flex flex-column md:flex-row justify-content-between align-items-start md:align-items-center gap-3 bg-white p-4 border-round-xl shadow-1">
        <div>
          <div class="flex align-items-center gap-2">
            <i class="pi pi-link text-primary text-2xl"></i>
            <h1 class="text-2xl font-bold text-900 m-0">System Account Mapping & Module Integration</h1>
          </div>
          <p class="text-500 m-0 mt-1">Configure automated sub-ledger postings from POS, Purchasing, NBR Tax, and Inventory into Chart of Accounts.</p>
        </div>

        <div class="flex align-items-center gap-2">
          <p-button
            type="button"
            icon="pi pi-bolt"
            label="Auto-Detect Defaults"
            [outlined]="true"
            severity="warn"
            (onClick)="autoDetectDefaults()"
            pTooltip="Automatically match accounts by COA standard code prefix"
          />
          <p-button
            type="button"
            icon="pi pi-check"
            label="Save All Mappings"
            severity="success"
            [loading]="saving()"
            (onClick)="saveMappings()"
          />
        </div>
      </div>

      <!-- Module Tabs -->
      <div class="flex flex-wrap gap-2">
        @for (mod of modules; track mod.key) {
          <button
            pButton
            type="button"
            [outlined]="activeModule() !== mod.key"
            severity="primary"
            class="px-4 py-2"
            (click)="activeModule.set(mod.key)"
          >
            <i [class]="mod.icon" class="mr-2"></i>
            <span>{{ mod.label }}</span>
          </button>
        }
      </div>

      <!-- Active Module Mappings Table -->
      <div class="bg-white p-4 border-round-xl shadow-1">
        <div class="mb-4">
          <h2 class="text-lg font-bold text-900 m-0">{{ currentModuleLabel() }} GL Routing Rules</h2>
          <p class="text-500 text-sm m-0 mt-1">When transactions are finalized in this module, the system automatically posts balanced debits/credits using these accounts.</p>
        </div>

        <p-table [value]="currentModuleDefinitions()" responsiveLayout="scroll" styleClass="p-datatable-gridlines p-datatable-striped">
          <ng-template pTemplate="header">
            <tr>
              <th style="width: 25%">Posting Rule / Target</th>
              <th style="width: 35%">Purpose & Audit Description</th>
              <th style="width: 15%" class="text-center">Required Nature</th>
              <th style="width: 25%">Assigned General Ledger Account</th>
            </tr>
          </ng-template>

          <ng-template pTemplate="body" let-def>
            <tr>
              <td>
                <div class="font-bold text-900">{{ def.label }}</div>
                <div class="text-xs font-mono text-500 mt-1">Key: {{ def.mappingKey }}</div>
              </td>
              <td>
                <span class="text-sm text-600">{{ def.description }}</span>
                <div class="text-xs text-400 mt-1">Standard COA Hint: {{ def.defaultCodeHint }}*</div>
              </td>
              <td class="text-center">
                <p-tag [value]="def.requiredType" [severity]="getTypeSeverity(def.requiredType)"></p-tag>
              </td>
              <td>
                <p-select
                  [options]="getFilteredAccountOptions(def)"
                  [(ngModel)]="selectedMappings[def.mappingKey]"
                  optionLabel="label"
                  optionValue="value"
                  placeholder="Select posting account..."
                  styleClass="w-full"
                ></p-select>
              </td>
            </tr>
          </ng-template>
        </p-table>
      </div>
    </div>
  `
})
export class AccountMappingComponent implements OnInit {
  private accountingService = inject(AccountingService);
  private messageService = inject(MessageService);

  loading = signal<boolean>(false);
  saving = signal<boolean>(false);

  accounts = signal<Account[]>([]);
  activeModule = signal<'POS' | 'PURCHASE' | 'TAX' | 'INVENTORY' | 'PAYROLL'>('POS');
  selectedMappings: Record<string, string> = {};

  modules = [
    { key: 'POS' as const, label: 'POS & Retail Sales', icon: 'pi pi-shopping-cart' },
    { key: 'PURCHASE' as const, label: 'Purchasing & AP', icon: 'pi pi-shopping-bag' },
    { key: 'TAX' as const, label: 'Tax & NBR VAT', icon: 'pi pi-percentage' },
    { key: 'INVENTORY' as const, label: 'Inventory & Assets', icon: 'pi pi-box' },
    { key: 'PAYROLL' as const, label: 'Payroll & Salaries', icon: 'pi pi-wallet' }
  ];

  currentModuleDefinitions = computed(() =>
    SYSTEM_MAPPING_DEFINITIONS.filter(d => d.moduleKey === this.activeModule())
  );

  currentModuleLabel = computed(() => {
    const mod = this.modules.find(m => m.key === this.activeModule());
    return mod ? mod.label : '';
  });

  ngOnInit(): void {
    this.loadData();
  }

  loadData(): void {
    this.loading.set(true);

    this.accountingService.getAccounts().subscribe({
      next: (accs) => {
        this.accounts.set(accs);
        this.loadExistingMappings();
      },
      error: () => this.loading.set(false)
    });
  }

  loadExistingMappings(): void {
    this.accountingService.getAccountMappings().subscribe({
      next: (mappings) => {
        for (const m of mappings) {
          this.selectedMappings[m.mappingKey] = m.accountId;
        }
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });
  }

  getFilteredAccountOptions(def: SystemMappingDefinition): { label: string; value: string }[] {
    const matching = this.accounts().filter(a => a.isTransaction && a.type === def.requiredType);
    return matching.map(a => ({
      label: `${a.code} - ${a.name}`,
      value: a.id
    }));
  }

  autoDetectDefaults(): void {
    let matchedCount = 0;
    for (const def of SYSTEM_MAPPING_DEFINITIONS) {
      let match = this.accounts().find(a => a.isTransaction && a.code.startsWith(def.defaultCodeHint));
      if (!match) {
        match = this.accounts().find(a => a.isTransaction && a.type === def.requiredType);
      }
      if (match) {
        this.selectedMappings[def.mappingKey] = match.id;
        matchedCount++;
      }
    }

    this.messageService.add({
      severity: 'info',
      summary: 'Auto-Detect Applied',
      detail: `Successfully resolved ${matchedCount} default system accounts by code hints.`
    });
  }

  saveMappings(): void {
    this.saving.set(true);

    const mappingsToSave: { moduleKey: string; mappingKey: string; accountId: string }[] = [];
    for (const def of SYSTEM_MAPPING_DEFINITIONS) {
      const accId = this.selectedMappings[def.mappingKey];
      if (accId) {
        mappingsToSave.push({
          moduleKey: def.moduleKey,
          mappingKey: def.mappingKey,
          accountId: accId
        });
      }
    }

    this.accountingService.updateAccountMappings(mappingsToSave).subscribe({
      next: () => {
        this.saving.set(false);
        this.messageService.add({
          severity: 'success',
          summary: 'Mappings Saved',
          detail: 'System sub-ledger GL mappings updated successfully.'
        });
      },
      error: () => {
        this.saving.set(false);
        this.messageService.add({
          severity: 'error',
          summary: 'Save Failed',
          detail: 'Could not persist account mappings to server.'
        });
      }
    });
  }

  getTypeSeverity(type: AccountType): 'success' | 'info' | 'warn' | 'danger' {
    switch (type) {
      case 'ASSET': return 'info';
      case 'LIABILITY': return 'warn';
      case 'EQUITY': return 'info';
      case 'REVENUE': return 'success';
      case 'EXPENSE': return 'danger';
      default: return 'info';
    }
  }
}
