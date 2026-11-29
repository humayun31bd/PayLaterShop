import { Component, input, output, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Account, AccountType } from '../../../../core/models/accounting.models';

@Component({
  selector: 'app-searchable-account-selector',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="account-selector-wrapper">
      <div
        class="selector-trigger"
        [class.has-selection]="!!selectedAccount()"
        [class.disabled]="disabled()"
        (click)="openModal()"
      >
        <div class="trigger-content">
          @if (selectedAccount(); as sel) {
            <span class="account-code-badge">{{ sel.code }}</span>
            <span class="account-name">{{ sel.name }}</span>
          } @else {
            <span class="placeholder">{{ placeholder() || 'Click to search & select account...' }}</span>
          }
        </div>
        <div class="trigger-actions">
          @if (selectedAccount() && !disabled()) {
            <button
              type="button"
              class="clear-btn"
              (click)="clearSelection($event)"
              title="Clear"
            >
              <i class="pi pi-times"></i>
            </button>
          }
          <i class="pi pi-search search-icon"></i>
        </div>
      </div>

      <!-- Search Dialog Modal -->
      @if (isModalOpen()) {
        <div class="modal-backdrop" (click)="closeModal()">
          <div class="modal-card" (click)="$event.stopPropagation()">
            <div class="modal-header">
              <div class="header-title">
                <i class="pi pi-book text-indigo"></i>
                <h3>Search & Select Account</h3>
              </div>
              <button type="button" class="close-icon-btn" (click)="closeModal()">
                <i class="pi pi-times"></i>
              </button>
            </div>

            <div class="search-bar-container">
              <i class="pi pi-search search-input-icon"></i>
              <input
                type="text"
                class="search-input"
                placeholder="Search by code, name, or type..."
                [ngModel]="searchQuery()"
                (ngModelChange)="searchQuery.set($event)"
                autofocus
              />
              @if (searchQuery()) {
                <button type="button" class="clear-query-btn" (click)="searchQuery.set('')">
                  <i class="pi pi-times-circle"></i>
                </button>
              }
            </div>

            <div class="account-list-viewport">
              @if (filteredAccounts().length === 0) {
                <div class="empty-state">
                  <i class="pi pi-folder-open"></i>
                  <p>No matching accounts found</p>
                </div>
              } @else {
                <div class="account-items">
                  @for (acc of filteredAccounts(); track acc.id) {
                    <div
                      class="account-row-item"
                      [class.selected]="acc.id === selectedAccountId()"
                      (click)="selectAccount(acc)"
                    >
                      <div class="type-icon-avatar" [ngClass]="'type-' + (acc.type || '').toLowerCase()">
                        <i class="pi" [ngClass]="getTypeIcon(acc.type)"></i>
                      </div>

                      <div class="item-info">
                        <div class="item-title">{{ acc.name }}</div>
                        <div class="item-sub">
                          <span class="code-tag">{{ acc.code }}</span>
                          <span class="type-tag">{{ acc.type }}</span>
                          @if (acc.isTransaction) {
                            <span class="txn-tag">Txn</span>
                          }
                          @if (acc.hasCostCenter) {
                            <span class="cc-tag">CC Required</span>
                          }
                        </div>
                      </div>

                      @if (acc.id === selectedAccountId()) {
                        <div class="selected-check">
                          <i class="pi pi-check"></i>
                        </div>
                      }
                    </div>
                  }
                </div>
              }
            </div>

            <div class="modal-footer">
              <span class="results-count">Showing {{ filteredAccounts().length }} accounts</span>
              <button type="button" class="btn-cancel" (click)="closeModal()">Cancel</button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .account-selector-wrapper {
      position: relative;
      width: 100%;
    }

    .selector-trigger {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 12px;
      border: 1px solid #d1d5db;
      border-radius: 8px;
      background: #ffffff;
      cursor: pointer;
      min-height: 40px;
      transition: all 0.2s ease;

      &:hover:not(.disabled) {
        border-color: #6366f1;
        box-shadow: 0 0 0 1px #6366f1;
      }

      &.disabled {
        background: #f3f4f6;
        cursor: not-allowed;
        opacity: 0.7;
      }

      .trigger-content {
        display: flex;
        align-items: center;
        gap: 8px;
        flex: 1;
        overflow: hidden;
        font-size: 13px;

        .account-code-badge {
          background: #e0e7ff;
          color: #4338ca;
          font-family: monospace;
          font-weight: 700;
          font-size: 11px;
          padding: 2px 6px;
          border-radius: 4px;
        }

        .account-name {
          font-weight: 600;
          color: #1f2937;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .placeholder {
          color: #9ca3af;
        }
      }

      .trigger-actions {
        display: flex;
        align-items: center;
        gap: 6px;

        .clear-btn {
          background: none;
          border: none;
          padding: 2px;
          color: #9ca3af;
          cursor: pointer;
          font-size: 11px;

          &:hover {
            color: #ef4444;
          }
        }

        .search-icon {
          color: #6366f1;
          font-size: 14px;
        }
      }
    }

    /* Modal Backdrop & Card */
    .modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 9999;
      background: rgba(0, 0, 0, 0.45);
      backdrop-filter: blur(2px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }

    .modal-card {
      background: #ffffff;
      border-radius: 14px;
      width: 100%;
      max-width: 580px;
      max-height: 85vh;
      display: flex;
      flex-direction: column;
      box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04);
      overflow: hidden;
    }

    .modal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 16px 20px;
      border-bottom: 1px solid #e5e7eb;

      .header-title {
        display: flex;
        align-items: center;
        gap: 10px;

        i {
          font-size: 20px;
          color: #4f46e5;
        }

        h3 {
          margin: 0;
          font-size: 17px;
          font-weight: 700;
          color: #111827;
        }
      }

      .close-icon-btn {
        background: none;
        border: none;
        font-size: 14px;
        color: #9ca3af;
        cursor: pointer;
        padding: 4px;

        &:hover {
          color: #374151;
        }
      }
    }

    .search-bar-container {
      display: flex;
      align-items: center;
      padding: 12px 20px;
      position: relative;
      border-bottom: 1px solid #f3f4f6;

      .search-input-icon {
        position: absolute;
        left: 32px;
        color: #9ca3af;
        font-size: 15px;
      }

      .search-input {
        width: 100%;
        padding: 9px 36px 9px 36px;
        border: 1px solid #d1d5db;
        border-radius: 8px;
        font-size: 13.5px;
        outline: none;

        &:focus {
          border-color: #6366f1;
          box-shadow: 0 0 0 2px rgba(99, 102, 241, 0.2);
        }
      }

      .clear-query-btn {
        position: absolute;
        right: 32px;
        background: none;
        border: none;
        color: #9ca3af;
        cursor: pointer;
      }
    }

    .account-list-viewport {
      flex: 1;
      overflow-y: auto;
      max-height: 400px;
      padding: 8px 12px;

      .empty-state {
        text-align: center;
        padding: 40px 20px;
        color: #9ca3af;

        i {
          font-size: 36px;
          margin-bottom: 8px;
        }
      }

      .account-items {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .account-row-item {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 10px 14px;
        border-radius: 8px;
        cursor: pointer;
        transition: background-color 0.15s ease;

        &:hover {
          background-color: #f8fafc;
        }

        &.selected {
          background-color: #eef2ff;
        }

        .type-icon-avatar {
          width: 32px;
          height: 32px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 13px;

          &.type-asset { background: #d1fae5; color: #059669; }
          &.type-liability { background: #fef3c7; color: #d97706; }
          &.type-equity { background: #ede9fe; color: #7c3aed; }
          &.type-revenue { background: #dbeafe; color: #2563eb; }
          &.type-expense { background: #fee2e2; color: #dc2626; }
        }

        .item-info {
          flex: 1;

          .item-title {
            font-size: 13.5px;
            font-weight: 600;
            color: #1f2937;
            margin-bottom: 3px;
          }

          .item-sub {
            display: flex;
            align-items: center;
            gap: 6px;
            font-size: 11px;

            .code-tag {
              font-family: monospace;
              color: #4b5563;
              font-weight: 600;
            }

            .type-tag {
              color: #6b7280;
            }

            .txn-tag {
              background: #ecfdf5;
              color: #047857;
              padding: 1px 4px;
              border-radius: 3px;
              font-weight: 700;
            }

            .cc-tag {
              background: #fffbeb;
              color: #b45309;
              padding: 1px 4px;
              border-radius: 3px;
              font-weight: 600;
            }
          }
        }

        .selected-check {
          color: #4f46e5;
          font-size: 16px;
        }
      }
    }

    .modal-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 20px;
      border-top: 1px solid #e5e7eb;
      background: #fafafa;

      .results-count {
        font-size: 12px;
        color: #6b7280;
      }

      .btn-cancel {
        padding: 6px 14px;
        background: #ffffff;
        border: 1px solid #d1d5db;
        border-radius: 6px;
        font-size: 12.5px;
        font-weight: 600;
        color: #374151;
        cursor: pointer;

        &:hover {
          background: #f3f4f6;
        }
      }
    }
  `]
})
export class SearchableAccountSelectorComponent {
  // Signal inputs: a computed() only re-runs when a *signal* it reads changes.
  // With plain @Input fields the filtered list was cached from the first open
  // (often while accounts were still loading = empty) and never refreshed,
  // so accounts could not be selected.
  selectedAccountId = input<string | null | undefined>(null);
  accounts = input<Account[] | null | undefined>([]);
  placeholder = input<string | undefined>();
  disabled = input(false);
  filterOnlyTransactions = input(false);

  accountSelected = output<Account | null>();

  isModalOpen = signal(false);
  searchQuery = signal('');

  selectedAccount = computed<Account | null>(() => {
    const id = this.selectedAccountId();
    if (!id) return null;
    return (this.accounts() ?? []).find(a => String(a.id) === String(id)) || null;
  });

  filteredAccounts = computed(() => {
    let list = this.accounts() ?? [];
    if (this.filterOnlyTransactions()) {
      list = list.filter(a => a.isTransaction);
    }
    const q = this.searchQuery().trim().toLowerCase();
    if (!q) return list;
    return list.filter(a =>
      (a.name ?? '').toLowerCase().includes(q) ||
      String(a.code ?? '').toLowerCase().includes(q) ||
      (a.type ?? '').toLowerCase().includes(q)
    );
  });

  openModal(): void {
    if (this.disabled()) return;
    this.searchQuery.set('');
    this.isModalOpen.set(true);
  }

  closeModal(): void {
    this.isModalOpen.set(false);
  }

  selectAccount(account: Account): void {
    this.accountSelected.emit(account);
    this.closeModal();
  }

  clearSelection(event: MouseEvent): void {
    event.stopPropagation();
    this.accountSelected.emit(null);
  }

  getTypeIcon(type: AccountType): string {
    switch (type) {
      case 'ASSET': return 'pi-wallet';
      case 'LIABILITY': return 'pi-credit-card';
      case 'EQUITY': return 'pi-chart-pie';
      case 'REVENUE': return 'pi-chart-line';
      case 'EXPENSE': return 'pi-shopping-cart';
      default: return 'pi-file';
    }
  }
}
