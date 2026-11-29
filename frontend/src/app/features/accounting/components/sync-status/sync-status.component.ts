import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';

export type SyncState = 'synced' | 'syncing' | 'offlinePending' | 'failed';

@Component({
  selector: 'app-sync-status',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div
      class="sync-status-badge"
      [class.synced]="syncState === 'synced'"
      [class.syncing]="syncState === 'syncing'"
      [class.pending]="syncState === 'offlinePending' || syncState === 'failed'"
      [title]="tooltipText"
      (click)="handleClick()"
    >
      <i class="pi" [ngClass]="iconClass"></i>
      <span class="label">{{ labelText }}</span>
      <i class="pi pi-refresh refresh-icon"></i>
    </div>
  `,
  styles: [`
    .sync-status-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 12px;
      border-radius: 20px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      user-select: none;
      transition: all 0.2s ease;
      border: 1px solid transparent;

      &.synced {
        background-color: rgba(16, 185, 129, 0.1);
        color: #10b981;
        border-color: rgba(16, 185, 129, 0.3);
      }

      &.syncing {
        background-color: rgba(245, 158, 11, 0.1);
        color: #f59e0b;
        border-color: rgba(245, 158, 11, 0.3);

        .pi-sync {
          animation: spin 1.2s linear infinite;
        }
      }

      &.pending {
        background-color: rgba(239, 68, 68, 0.1);
        color: #ef4444;
        border-color: rgba(239, 68, 68, 0.3);
      }

      &:hover {
        opacity: 0.9;
        transform: translateY(-1px);
      }

      .refresh-icon {
        font-size: 11px;
        opacity: 0.7;
      }
    }

    @keyframes spin {
      100% {
        transform: rotate(360deg);
      }
    }
  `]
})
export class SyncStatusComponent {
  @Input() syncState: SyncState = 'synced';
  @Input() pendingCount = 0;
  @Input() lastSyncedAt?: string;
  @Output() syncPressed = new EventEmitter<void>();

  get iconClass(): string {
    switch (this.syncState) {
      case 'synced':
        return 'pi-cloud';
      case 'syncing':
        return 'pi-sync';
      case 'offlinePending':
      case 'failed':
      default:
        return 'pi-cloud-download';
    }
  }

  get labelText(): string {
    switch (this.syncState) {
      case 'synced':
        return 'Synced';
      case 'syncing':
        return 'Syncing...';
      case 'offlinePending':
      case 'failed':
      default:
        return `${this.pendingCount} Pending`;
    }
  }

  get tooltipText(): string {
    switch (this.syncState) {
      case 'synced':
        return 'All changes synced to cloud';
      case 'syncing':
        return 'Syncing outbox queue...';
      case 'offlinePending':
      case 'failed':
      default:
        return `${this.pendingCount} pending items waiting for cloud sync`;
    }
  }

  handleClick(): void {
    if (this.syncState !== 'syncing') {
      this.syncPressed.emit();
    }
  }
}
