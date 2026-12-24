// @vitest-environment jsdom
import { createSettingsCard, createSettingsUi } from './settings-builder';

describe('Settings builder (req-491, SDK 1.87 api.ui.settings)', () => {
  it('draws a head, a card and rows with name, description and control', () => {
    const card = createSettingsUi().card({ title: 'Links', section: 'links' });
    card.row({ label: 'When a note moves', description: 'Links are rewritten.', key: 'vault.links' }).select({
      value: 'ask',
      options: [
        { value: 'ask', label: 'Ask' },
        { value: 'never', label: 'Never' },
      ],
      onChange: () => undefined,
    });
    const root = card.element;
    expect(root.dataset['settingsSection']).toBe('links');
    expect(root.querySelector('.sc-head')?.textContent).toBe('Links');
    const row = root.querySelector('.sc-card > .sc-row') as HTMLElement;
    expect(row.dataset['settingKey']).toBe('vault.links');
    expect(row.querySelector('.sc-name')?.textContent).toBe('When a note moves');
    expect(row.querySelector('.sc-desc')?.textContent).toBe('Links are rewritten.');
    expect((row.querySelector('.sc-ctl select') as HTMLSelectElement).value).toBe('ask');
  });

  it('leaves the head out of an untitled card', () => {
    const card = createSettingsCard();
    expect(card.element.querySelector('.sc-head')).toBeNull();
  });

  it('reports a switch, a text field on leave and a number', () => {
    const seen: unknown[] = [];
    const card = createSettingsCard();
    const toggle = card.row({ label: 'On' }).toggle({ value: false, onChange: (v) => seen.push(v) });
    expect(toggle.getAttribute('role')).toBe('switch');
    expect(toggle.classList.contains('sc-switch')).toBe(true);
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    const text = card.row({ label: 'Path' }).text({ value: '', mono: true, onChange: (v) => seen.push(v) });
    text.value = 'C:/git.exe';
    text.dispatchEvent(new Event('input'));
    expect(seen).toEqual([true]);
    text.dispatchEvent(new Event('change'));
    const num = card.row({ label: 'Days' }).number({ value: 3, min: 1, onChange: (v) => seen.push(v) });
    num.value = '7';
    num.dispatchEvent(new Event('change'));
    expect(seen).toEqual([true, 'C:/git.exe', 7]);
    expect(text.classList.contains('mono-input')).toBe(true);
  });

  it('carries buttons, values, free blocks and a head button', () => {
    const clicks: string[] = [];
    const card = createSettingsCard();
    const row = card.row({ label: 'Status' });
    row.value('Up to date');
    row.button({ label: 'Check now', onClick: () => clicks.push('check') }).click();
    row.setDescription('Checked today');
    expect(row.element.querySelector('.sc-desc')?.textContent).toBe('Checked today');
    row.setDescription('');
    expect(row.element.querySelector('.sc-desc')).toBeNull();
    const block = document.createElement('ul');
    card.block(block);
    expect(card.card.lastElementChild?.classList.contains('sc-block')).toBe(true);
    card.headButton({ label: 'Install…', onClick: () => clicks.push('install') }).click();
    expect(card.element.firstElementChild?.classList.contains('sc-head')).toBe(true);
    expect(row.element.querySelector('.sc-value')?.textContent).toBe('Up to date');
    expect(row.element.querySelector('button')?.className).toBe('ghost');
    expect(clicks).toEqual(['check', 'install']);
  });
});
