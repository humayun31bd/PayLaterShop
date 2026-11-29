import { HelpLinkComponent } from '../../shared/help-link.component';
import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SettingsHubService, UserItem } from '../../core/services/settings-hub.service';
import { MainLayoutComponent, SidebarGroup } from '../../layout/main-layout/main-layout.component';

const ADMIN_ROLES = ['SUPERADMIN', 'TENANT_ADMIN'];

@Component({
  selector: 'app-users-panel',
  standalone: true,
  imports: [HelpLinkComponent, CommonModule, FormsModule],
  templateUrl: './users-panel.component.html',
  styleUrls: ['./settings-panel.scss']
})
export class UsersPanelComponent implements OnInit {
  private api = inject(SettingsHubService);
  items = signal<UserItem[]>([]);
  isLoading = signal(false);
  bannerError = signal<string | null>(null);
  bannerSuccess = signal<string | null>(null);
  showDialog = signal(false);
  editingId: string | null = null;
  searchQuery = '';
  roleFilter = 'All';
  formEmail = '';
  formPassword = '';
  formRole = 'EMPLOYEE';
  roles = ['SUPERADMIN', 'TENANT_ADMIN', 'TENANT_USER', 'EMPLOYEE'];

  // Menu access
  readonly menu: SidebarGroup[] = MainLayoutComponent.MENU;
  accessUser = signal<UserItem | null>(null);
  /** true = full access (only for non-employee roles). */
  accessAll = false;
  accessSet = new Set<string>();
  accessSaving = signal(false);

  ngOnInit() { this.load(); }

  filtered() {
    const q = this.searchQuery.toLowerCase();
    return this.items().filter(u => {
      const match = !q || u.email.toLowerCase().includes(q);
      const roleOk = this.roleFilter === 'All' || u.role === this.roleFilter;
      return match && roleOk;
    });
  }

  displayRole(role?: string) {
    if (role === 'TENANT_ADMIN') return 'ADMIN';
    if (role === 'TENANT_USER') return 'STAFF';
    return role || 'EMPLOYEE';
  }

  isAdmin(u: UserItem) { return ADMIN_ROLES.includes(u.role || ''); }

  accessSummary(u: UserItem): string {
    if (this.isAdmin(u)) return 'All menus (admin)';
    const list = u.menuAccess;
    if (!Array.isArray(list)) return u.role === 'EMPLOYEE' ? 'Self-Service only' : 'All menus';
    const n = list.filter(r => r !== '/my').length;
    return n ? `Self-Service + ${n} page${n === 1 ? '' : 's'}` : 'Self-Service only';
  }

  load() {
    this.isLoading.set(true);
    this.api.getUsers().subscribe({
      next: res => { this.items.set(res.users || []); this.isLoading.set(false); },
      error: err => { this.isLoading.set(false); this.bannerError.set(err.error?.message || 'Failed to load users.'); }
    });
  }

  openAdd(user?: UserItem) {
    this.editingId = user?.id || null;
    this.formEmail = user?.email || '';
    this.formPassword = '';
    this.formRole = user?.role || 'EMPLOYEE';
    this.showDialog.set(true);
  }

  save() {
    if (!this.formEmail.trim() || (!this.editingId && !this.formPassword)) {
      this.bannerError.set('Email and password are required for new users.');
      return;
    }
    const payload: { email: string; role: string; password?: string } = {
      email: this.formEmail.trim(),
      role: this.formRole
    };
    if (this.formPassword) payload.password = this.formPassword;
    const req = this.editingId
      ? this.api.updateUser(this.editingId, payload)
      : this.api.createUser({ email: payload.email, password: this.formPassword, role: payload.role });
    req.subscribe({
      next: () => { this.showDialog.set(false); this.bannerSuccess.set('User saved.'); this.load(); },
      error: err => { this.bannerError.set(err.error?.message || 'Failed to save user.'); }
    });
  }

  remove(user: UserItem) {
    if (!confirm(`Delete ${user.email}?`)) return;
    this.api.deleteUser(user.id).subscribe({
      next: () => { this.bannerSuccess.set('Deleted user.'); this.load(); },
      error: err => { this.bannerError.set(err.error?.message || 'Cannot delete this user.'); }
    });
  }

  // ---- Menu access ----
  openAccess(u: UserItem) {
    const list = u.menuAccess;
    this.accessAll = !Array.isArray(list) && u.role !== 'EMPLOYEE';
    this.accessSet = new Set(Array.isArray(list) ? list : ['/my']);
    this.accessSet.add('/my');
    this.accessUser.set(u);
  }

  has(route: string) { return this.accessSet.has(route); }

  toggle(route: string) {
    if (route === '/my') return; // Self-Service is always on
    this.accessSet.has(route) ? this.accessSet.delete(route) : this.accessSet.add(route);
  }

  groupState(g: SidebarGroup): 'all' | 'some' | 'none' {
    const n = g.children.filter(c => this.accessSet.has(c.route)).length;
    return n === 0 ? 'none' : n === g.children.length ? 'all' : 'some';
  }

  toggleGroup(g: SidebarGroup) {
    const on = this.groupState(g) !== 'all';
    for (const c of g.children) {
      if (c.route === '/my') continue;
      on ? this.accessSet.add(c.route) : this.accessSet.delete(c.route);
    }
  }

  selectNone() { this.accessSet = new Set(['/my']); }
  selectAll() { this.accessSet = new Set(this.menu.flatMap(g => g.children.map(c => c.route))); }
  grantedCount() { return this.accessSet.size; }

  saveAccess() {
    const u = this.accessUser();
    if (!u) return;
    const menuAccess = this.accessAll && u.role !== 'EMPLOYEE' ? null : [...this.accessSet];
    this.accessSaving.set(true);
    this.api.updateUser(u.id, { menuAccess }).subscribe({
      next: () => {
        this.accessSaving.set(false);
        this.accessUser.set(null);
        this.bannerSuccess.set(`Menu access saved for ${u.email}. It applies the next time they open or refresh the ERP.`);
        this.load();
      },
      error: err => { this.accessSaving.set(false); this.bannerError.set(err.error?.message || 'Failed to save menu access.'); }
    });
  }
}
