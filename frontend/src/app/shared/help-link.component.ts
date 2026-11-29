import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Small "Help" link to /help/<topic>. Opens in a new tab so the user keeps their work. */
@Component({
  selector: 'app-help-link',
  standalone: true,
  imports: [RouterLink],
  template: `<a class="help-link no-print" [routerLink]="['/help', topic()]" target="_blank" rel="noopener" [title]="'Open help: ' + label()">
    <i class="pi pi-question-circle"></i> {{ label() }}</a>`,
  styles: [`.help-link { display: inline-flex; align-items: center; gap: .25rem; font-size: .8rem; font-weight: 600; color: #4f46e5;
    text-decoration: none; padding: .15rem .5rem; border: 1px solid #c7d2fe; border-radius: 999px; background: #eef2ff; margin-left: .4rem; vertical-align: middle; }
    .help-link:hover { background: #e0e7ff; }`]
})
export class HelpLinkComponent {
  topic = input.required<string>();
  label = input('Help');
}
