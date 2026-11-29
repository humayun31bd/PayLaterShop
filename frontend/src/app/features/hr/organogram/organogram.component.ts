import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HrService, Employee } from '../../../core/services/hr.service';

interface OrgNode {
  employee: Employee;
  children: OrgNode[];
}

@Component({
  selector: 'app-organogram',
  standalone: true,
  imports: [CommonModule, RouterModule, FormsModule],
  templateUrl: './organogram.component.html',
  styleUrls: ['./organogram.component.scss']
})
export class OrganogramComponent implements OnInit {
  private hrService = inject(HrService);

  employees = signal<Employee[]>([]);
  isLoading = signal(true);
  loadError = signal<string | null>(null);
  searchQuery = signal('');
  expandedIds = signal<Set<string>>(new Set());

  /** Build tree from managerId relationships */
  orgTree = computed<OrgNode[]>(() => {
    const all = this.employees();
    if (!all.length) return [];

    // Find root employees (no manager, or manager not in list)
    const ids = new Set(all.map(e => e.id));
    const roots = all.filter(e => !e.managerId || !ids.has(e.managerId));

    const buildNode = (emp: Employee): OrgNode => ({
      employee: emp,
      children: all
        .filter(e => e.managerId === emp.id)
        .map(buildNode)
    });

    return roots.map(buildNode);
  });

  /** Flat list for search highlight */
  flatList = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    if (!q) return new Set<string>();
    return new Set(
      this.employees()
        .filter(e =>
          `${e.firstName} ${e.lastName}`.toLowerCase().includes(q) ||
          (e.designationName ?? '').toLowerCase().includes(q) ||
          (e.departmentName ?? '').toLowerCase().includes(q)
        )
        .map(e => e.id)
    );
  });

  totalEmployees = computed(() => this.employees().length);
  departments = computed(() => new Set(this.employees().map(e => e.departmentName).filter(Boolean)).size);

  ngOnInit() {
    this.hrService.getEmployees().subscribe({
      next: data => {
        this.employees.set(Array.isArray(data) ? data : []);
        // Start with top-level nodes expanded
        const roots = this.orgTree();
        const ids = new Set(roots.map(n => n.employee.id));
        this.expandedIds.set(ids);
        this.isLoading.set(false);
      },
      error: err => {
        this.loadError.set(err.error?.error || err.message || 'Failed to load employees.');
        this.isLoading.set(false);
      }
    });
  }

  toggleExpand(id: string) {
    this.expandedIds.update(set => {
      const next = new Set(set);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  isExpanded(id: string): boolean {
    return this.expandedIds().has(id);
  }

  expandAll() {
    this.expandedIds.set(new Set(this.employees().map(e => e.id)));
  }

  collapseAll() {
    this.expandedIds.set(new Set());
  }

  isHighlighted(id: string): boolean {
    const q = this.searchQuery().trim();
    return q.length > 0 && this.flatList().has(id);
  }

  initials(emp: Employee): string {
    return `${(emp.firstName || '?').charAt(0)}${(emp.lastName || '').charAt(0)}`.toUpperCase();
  }

  avatarBg(emp: Employee): string {
    const palette = ['#6366f1','#0ea5e9','#10b981','#f59e0b','#ef4444','#8b5cf6','#ec4899','#14b8a6'];
    const code = (emp.firstName?.charCodeAt(0) ?? 65) + (emp.lastName?.charCodeAt(0) ?? 65);
    return palette[code % palette.length];
  }

  statusClass(status: string): string {
    if (status === 'ACTIVE') return 'active';
    if (status === 'INACTIVE') return 'inactive';
    return 'left';
  }
}
