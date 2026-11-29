import { Component, computed, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { signal } from '@angular/core';
import { HELP_BY_ID, HELP_TOPICS, HelpTopic } from './help-content';

/** Help Center: /help (index) and /help/:topic. Every topic has a stable link you can share or bookmark. */
@Component({
  selector: 'app-help-center',
  standalone: true,
  imports: [RouterLink, FormsModule],
  template: `
  <div class="help">
    <aside class="nav no-print">
      <h2><i class="pi pi-question-circle"></i> Help Center</h2>
      <input class="search" placeholder="Search help..." [ngModel]="q()" (ngModelChange)="q.set($event)" />
      @for (g of groups(); track g.name) {
        <div class="grp">{{ g.name }}</div>
        @for (t of g.topics; track t.id) {
          <a [routerLink]="['/help', t.id]" [class.on]="t.id === topic()?.id">{{ t.title }}</a>
        }
      }
    </aside>

    <main class="doc">
      @if (topic(); as t) {
        <div class="crumbs no-print"><a routerLink="/help">Help</a> / {{ t.group }} / {{ t.title }}</div>
        <div class="title-row">
          <h1>{{ t.title }}</h1>
          <span class="actions no-print">
            <a class="btn" [routerLink]="t.route.split('?')[0]" [queryParams]="qp(t.route)"><i class="pi pi-external-link"></i> Open page</a>
            <button class="btn" (click)="copyLink()"><i class="pi pi-link"></i> {{ copied() ? 'Link copied' : 'Copy link' }}</button>
            <button class="btn" (click)="print()"><i class="pi pi-print"></i> Print</button>
          </span>
        </div>
        <p class="summary">{{ t.summary }}</p>
        @for (s of t.sections; track s.heading) {
          <section>
            <h3>{{ s.heading }}</h3>
            @if (s.body) { <p>{{ s.body }}</p> }
            @if (s.steps) { <ol>@for (st of s.steps; track $index) { <li>{{ st }}</li> }</ol> }
            @if (s.table) {
              <table>
                <thead><tr>@for (h of s.table.head; track $index) { <th>{{ h }}</th> }</tr></thead>
                <tbody>@for (r of s.table.rows; track $index) { <tr>@for (c of r; track $index) { <td>{{ c }}</td> }</tr> }</tbody>
              </table>
            }
          </section>
        }
        @if (related().length) {
          <div class="related no-print">
            <strong>Related:</strong>
            @for (r of related(); track r.id) { <a [routerLink]="['/help', r.id]">{{ r.title }}</a> }
          </div>
        }
      } @else {
        <h1>Help Center</h1>
        <p class="summary">Step-by-step guides for every HR, payroll and bonus page. Use the <i class="pi pi-question-circle"></i> Help link on any page to jump straight to its guide.</p>
        <div class="cards">
          @for (t of filtered(); track t.id) {
            <a class="card" [routerLink]="['/help', t.id]">
              <span class="g">{{ t.group }}</span>
              <strong>{{ t.title }}</strong>
              <span>{{ t.summary }}</span>
            </a>
          } @empty { <p>No help topic matches "{{ q() }}".</p> }
        </div>
      }
    </main>
  </div>`,
  styles: [`
    .help { display: grid; grid-template-columns: 260px 1fr; gap: 1.5rem; padding: 1.5rem; align-items: start; }
    .nav { position: sticky; top: 1rem; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 1rem; }
    .nav h2 { font-size: 1rem; margin: 0 0 .75rem; display: flex; gap: .5rem; align-items: center; }
    .search { width: 100%; padding: .5rem .7rem; border: 1px solid #cbd5e1; border-radius: 8px; margin-bottom: .5rem; box-sizing: border-box; }
    .grp { font-size: .7rem; text-transform: uppercase; color: #94a3b8; font-weight: 700; margin: .9rem 0 .3rem; }
    .nav a { display: block; padding: .4rem .6rem; border-radius: 6px; color: #334155; text-decoration: none; font-size: .86rem; }
    .nav a:hover { background: #f1f5f9; } .nav a.on { background: #eef2ff; color: #4338ca; font-weight: 600; }
    .doc { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 1.5rem 2rem; max-width: 960px; color: #0f172a; }
    .crumbs { font-size: .78rem; color: #94a3b8; margin-bottom: .5rem; } .crumbs a { color: #6366f1; text-decoration: none; }
    .title-row { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
    h1 { font-size: 1.5rem; margin: 0; }
    .actions { display: flex; gap: .5rem; }
    .btn { border: 1px solid #cbd5e1; background: #fff; border-radius: 8px; padding: .4rem .75rem; font-size: .8rem; cursor: pointer; color: #334155; text-decoration: none; display: inline-flex; gap: .35rem; align-items: center; }
    .btn:hover { background: #f8fafc; }
    .summary { color: #475569; font-size: .95rem; margin: .75rem 0 1.25rem; }
    section { margin-bottom: 1.4rem; } h3 { font-size: 1.02rem; margin: 0 0 .5rem; color: #1e293b; }
    p, li { font-size: .9rem; line-height: 1.6; } ol { padding-left: 1.3rem; margin: 0; }
    table { width: 100%; border-collapse: collapse; font-size: .85rem; }
    th, td { border: 1px solid #e2e8f0; padding: .5rem .7rem; text-align: left; vertical-align: top; } th { background: #f8fafc; }
    .related { border-top: 1px solid #e2e8f0; padding-top: 1rem; font-size: .85rem; display: flex; gap: .75rem; flex-wrap: wrap; }
    .related a { color: #4f46e5; }
    .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 1rem; }
    .card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 1rem; text-decoration: none; color: #334155; display: flex; flex-direction: column; gap: .35rem; font-size: .83rem; }
    .card:hover { border-color: #a5b4fc; box-shadow: 0 2px 8px rgba(79,70,229,.08); }
    .card strong { color: #0f172a; font-size: .95rem; } .card .g { font-size: .68rem; text-transform: uppercase; color: #6366f1; font-weight: 700; }
    @media (max-width: 900px) { .help { grid-template-columns: 1fr; } .nav { position: static; } }
    @media print { .no-print { display: none !important; } .help { display: block; padding: 0; } .doc { border: 0; padding: 0; max-width: none; } }
  `]
})
export class HelpCenterComponent {
  private route = inject(ActivatedRoute);
  qp(r: string): Record<string, string> { const q = r.split('?')[1]; return q ? Object.fromEntries(new URLSearchParams(q)) : {}; }
  private id = toSignal(this.route.paramMap.pipe(map(p => p.get('topic'))), { initialValue: null });
  q = signal('');
  copied = signal(false);

  topic = computed<HelpTopic | null>(() => HELP_BY_ID[this.id() ?? ''] ?? null);
  related = computed(() => (this.topic()?.related ?? []).map(id => HELP_BY_ID[id]).filter(Boolean));
  filtered = computed(() => {
    const q = this.q().toLowerCase().trim();
    if (!q) return HELP_TOPICS;
    return HELP_TOPICS.filter(t => [t.title, t.summary, ...t.sections.map(s => `${s.heading} ${s.body ?? ''} ${(s.steps ?? []).join(' ')}`)]
      .join(' ').toLowerCase().includes(q));
  });
  groups = computed(() => {
    const out: { name: string; topics: HelpTopic[] }[] = [];
    for (const t of this.filtered()) {
      let g = out.find(x => x.name === t.group);
      if (!g) out.push(g = { name: t.group, topics: [] });
      g.topics.push(t);
    }
    return out;
  });

  copyLink() {
    navigator.clipboard?.writeText(location.href).then(() => { this.copied.set(true); setTimeout(() => this.copied.set(false), 2000); });
  }
  print() { window.print(); }
}
