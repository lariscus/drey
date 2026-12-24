// @vitest-environment jsdom
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { createSettingsCard } from '../settings-builder';
import { SettingsCard, SettingsRow } from './settings-card';

@Component({
  imports: [SettingsCard, SettingsRow],
  template: `
    <app-set-card title="History" section="history">
      <app-set-row key="vault.history" for="h" label="Keep a local history" description="Earlier versions stay here.">
        <input id="h" type="checkbox" role="switch" class="sc-switch" />
      </app-set-row>
      <app-set-row label="Keep versions for (days)" [sub]="true">
        <input type="number" />
      </app-set-row>
    </app-set-card>
  `,
})
class AngularPage {}

/** The class structure of a card, tag names of Angular hosts left out: what the CSS sees. */
function shape(node: Element): unknown {
  const classes = [...node.classList].filter((c) => !c.startsWith('ng-')).sort();
  const attrs = ['data-settings-section', 'data-setting-key', 'role', 'type']
    .filter((a) => node.hasAttribute(a))
    .map((a) => `${a}=${node.getAttribute(a)}`);
  const text = node.children.length === 0 ? (node.textContent ?? '').trim() : '';
  return { classes, attrs, text, children: [...node.children].map(shape) };
}

describe('Settings card (req-491): Angular and the plugin builder write one structure', () => {
  it('matches the builder card for card for the same rows', () => {
    const fixture = TestBed.createComponent(AngularPage);
    fixture.detectChanges();
    const angular = (fixture.nativeElement as HTMLElement).querySelector('.sc-group');
    expect(angular).not.toBeNull();

    const card = createSettingsCard({ title: 'History', section: 'history' });
    card
      .row({ label: 'Keep a local history', description: 'Earlier versions stay here.', key: 'vault.history' })
      .toggle({ value: false, onChange: () => undefined });
    card.row({ label: 'Keep versions for (days)', sub: true }).number({ value: 30, onChange: () => undefined });

    expect(shape(angular!)).toEqual(shape(card.element));
  });

  it('labels the control with the row name', () => {
    const fixture = TestBed.createComponent(AngularPage);
    fixture.detectChanges();
    const label = (fixture.nativeElement as HTMLElement).querySelector('label.sc-name');
    expect(label?.getAttribute('for')).toBe('h');

    const row = createSettingsCard().row({ label: 'Name' });
    const input = row.text({ value: '', onChange: () => undefined });
    expect(row.element.querySelector('label')?.htmlFor).toBe(input.id);
  });
});
