import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component } from '@angular/core';
import { CHEVRON_SIZE, ICON_SIZE, ICON_STROKE } from '../../../shared/icon-make';
import { createIconElement, Icon } from './icon';

@Component({
  imports: [Icon],
  template: `
    <app-icon name="settings" />
    <app-icon chevron name="chevron-down" />
  `,
})
class Host {}

describe('Icon', () => {
  let fixture: ComponentFixture<Host>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [Host] }).compileComponents();
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
  });

  it('renders the named glyph in the one make: 18 px, a 1.5 stroke, on the 24-unit grid (req-727)', () => {
    const svg = (fixture.nativeElement as HTMLElement).querySelector('svg')!;
    expect(svg.getAttribute('width')).toBe(String(ICON_SIZE));
    expect(svg.getAttribute('height')).toBe(String(ICON_SIZE));
    expect(svg.getAttribute('stroke-width')).toBe(String(ICON_STROKE));
    expect(svg.getAttribute('stroke-linecap')).toBe('round');
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(ICON_SIZE).toBe(18);
    expect(ICON_STROKE).toBe(1.5);
    // settings = one path + one circle
    expect(svg.querySelectorAll('path').length).toBe(1);
    expect(svg.querySelectorAll('circle').length).toBe(1);
  });

  it('draws a disclosure chevron at the make\'s chevron size, 16 px, with the same stroke', () => {
    const chevron = (fixture.nativeElement as HTMLElement).querySelectorAll('svg')[1]!;
    expect(chevron.getAttribute('width')).toBe(String(CHEVRON_SIZE));
    expect(chevron.getAttribute('height')).toBe(String(CHEVRON_SIZE));
    expect(chevron.getAttribute('stroke-width')).toBe(String(ICON_STROKE));
    expect(CHEVRON_SIZE).toBe(16);
  });

  it('renders every name added for req-75 as a non-empty SVG', () => {
    for (const name of ['external-link', 'messages-square', 'mic', 'rocket', 'hammer', 'hand', 'users', 'user', 'circle-play', 'inbox']) {
      const svg = createIconElement(name);
      expect(svg.childNodes.length, name).toBeGreaterThan(0);
      expect(svg.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('draws every icon at 18 px with a 1.5 stroke, round caps, whatever size the caller asks for', () => {
    // The plugin API still accepts a size; the host ignores all but the make's chevron size (req-412, one icon set).
    for (const asked of [9, 12, 14, 20, undefined]) {
      const svg = createIconElement('check', asked);
      expect(svg.getAttribute('width'), String(asked)).toBe('18');
      expect(svg.getAttribute('height'), String(asked)).toBe('18');
    }
    const svg = createIconElement('check');
    expect(svg.getAttribute('stroke-width')).toBe('1.5');
    expect(svg.getAttribute('stroke-linecap')).toBe('round');
    expect(svg.getAttribute('stroke-linejoin')).toBe('round');
    expect(svg.getAttribute('fill')).toBe('none');
    expect(svg.getAttribute('stroke')).toBe('currentColor');
  });

  it('gives api.ui.icon the chevron size only for 16', () => {
    const chevron = createIconElement('chevron-right', 16);
    expect(chevron.getAttribute('width')).toBe('16');
    expect(chevron.getAttribute('height')).toBe('16');
    expect(chevron.getAttribute('stroke-width')).toBe('1.5');
  });
});
