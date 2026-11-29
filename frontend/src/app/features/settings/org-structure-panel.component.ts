import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';

interface Division { id: string; code: string | null; name: string; head_name: string | null; address: string | null; is_active: number; region_count: number }
interface Region { id: string; division_id: string; division_name: string; code: string | null; name: string; head_name: string | null; address: string | null; is_active: number; branch_count: number }
interface OrgBranch { id: string; name: string; address: string | null; region_id: string | null; region_name: string | null; division_name: string | null }
type Kind = 'division' | 'region';

/** Settings > Divisions & Regions: Division -> Region -> Branch. */
@Component({
  selector: 'app-org-structure-panel',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './org-structure-panel.component.html',
  styleUrls: ['./settings-panel.scss']
})
export class OrgStructurePanelComponent implements OnInit {
  private http = inject(HttpClient);
  tab = signal<'division' | 'region' | 'branch'>('division');
  divisions = signal<Division[]>([]);
  regions = signal<Region[]>([]);
  branches = signal<OrgBranch[]>([]);
  isLoading = signal(false);
  bannerError = signal<string | null>(null);
  bannerSuccess = signal<string | null>(null);
  search = signal('');
  divisionFilter = signal('');

  dialog = signal<Kind | null>(null);
  form: { id: string; name: string; code: string; headName: string; address: string; divisionId: string; isActive: boolean } = this.blank();

  ngOnInit() { this.load(); }

  private blank() { return { id: '', name: '', code: '', headName: '', address: '', divisionId: '', isActive: true }; }
  private q(s: string | null | undefined) { return (s || '').toLowerCase().includes(this.search().toLowerCase().trim()); }

  fDivisions = computed(() => this.divisions().filter(d => this.q(d.name) || this.q(d.code)));
  fRegions = computed(() => this.regions().filter(r => (!this.divisionFilter() || r.division_id === this.divisionFilter()) && (this.q(r.name) || this.q(r.code) || this.q(r.division_name))));
  fBranches = computed(() => this.branches().filter(b => this.q(b.name) || this.q(b.region_name) || this.q(b.division_name)));
  unassigned = computed(() => this.branches().filter(b => !b.region_id).length);

  load() {
    this.isLoading.set(true);
    this.http.get<{ data: { divisions: Division[]; regions: Region[]; branches: OrgBranch[] } }>('/settings/org-structure').subscribe({
      next: r => { this.divisions.set(r.data.divisions); this.regions.set(r.data.regions); this.branches.set(r.data.branches); this.isLoading.set(false); },
      error: e => { this.isLoading.set(false); this.bannerError.set(e.error?.error || 'Failed to load.'); }
    });
  }

  private post(body: Record<string, unknown>, ok: string) {
    this.bannerError.set(null);
    this.http.post('/settings/org-structure', body).subscribe({
      next: () => { this.bannerSuccess.set(ok); this.dialog.set(null); this.load(); },
      error: e => this.bannerError.set(e.error?.error || 'Request failed.')
    });
  }

  open(kind: Kind, item?: Division | Region) {
    this.bannerError.set(null); this.bannerSuccess.set(null);
    this.form = item ? {
      id: item.id, name: item.name, code: item.code || '', headName: item.head_name || '', address: item.address || '',
      divisionId: (item as Region).division_id || '', isActive: item.is_active !== 0,
    } : { ...this.blank(), divisionId: kind === 'region' ? (this.divisionFilter() || this.divisions()[0]?.id || '') : '' };
    this.dialog.set(kind);
  }

  save() {
    const kind = this.dialog(); if (!kind) return;
    if (!this.form.name.trim()) { this.bannerError.set('Name is required.'); return; }
    this.post({ action: 'save', kind, ...this.form }, `${kind === 'division' ? 'Division' : 'Region'} saved.`);
  }

  remove(kind: Kind, item: Division | Region) {
    if (!confirm(`Delete "${item.name}"?`)) return;
    this.post({ action: 'delete', kind, id: item.id }, 'Deleted.');
  }

  assign(b: OrgBranch, regionId: string) { this.post({ action: 'assignBranch', branchId: b.id, regionId: regionId || null }, `${b.name} updated.`); }
}
