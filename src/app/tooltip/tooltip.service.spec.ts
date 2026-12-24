// @vitest-environment jsdom
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOOLTIP_DELAY_MS, TooltipService, tooltipHost } from './tooltip.service';

function over(el: Element): void {
  el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
}

describe('tooltipHost', () => {
  it('picks the innermost titled element', () => {
    document.body.innerHTML = '<div title="Outer"><button title="Inner"><span id="t"></span></button></div>';
    expect(tooltipHost(document.getElementById('t'))?.getAttribute('title')).toBe('Inner');
  });

  it('keeps a container quiet over a control without a title', () => {
    document.body.innerHTML = '<div title="Outer"><button id="b"><span id="t"></span></button></div>';
    expect(tooltipHost(document.getElementById('t'))).toBeNull();
    expect(tooltipHost(document.getElementById('b'))).toBeNull();
  });

  it('gives the container its hint on its bare area', () => {
    document.body.innerHTML = '<div id="o" title="Outer"><button title="B"></button></div>';
    expect(tooltipHost(document.getElementById('o'))?.getAttribute('title')).toBe('Outer');
  });

  it('keeps a titled control that is itself the host', () => {
    document.body.innerHTML = '<button id="b" title="Go"></button>';
    expect(tooltipHost(document.getElementById('b'))?.id).toBe('b');
  });
});

describe('TooltipService', () => {
  const service = new TooltipService();
  service.start();
  afterAll(() => service.ngOnDestroy());
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  const shown = (): string[] => [...document.querySelectorAll('.tooltip')].map((n) => n.textContent ?? '');

  it('draws nothing more once its injector ended: a second service that was destroyed adds no tooltip', () => {
    const gone = new TooltipService();
    gone.start();
    gone.ngOnDestroy();
    document.body.innerHTML = '<button id="b" title="Close"></button>';
    over(document.getElementById('b') as Element);
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    expect(shown()).toEqual(['Close']);
  });

  it('shows only the button hint when moving from the container onto it', () => {
    document.body.innerHTML = '<div id="o" title="Drag"><button id="b" title="Close"></button></div>';
    over(document.getElementById('o') as Element);
    over(document.getElementById('b') as Element);
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    expect(shown()).toEqual(['Close']);
  });

  it('adds what waits and what runs there, a line each', () => {
    document.body.innerHTML = '<button id="b" title="Travel blog" data-tooltip-waiting="Waiting for you: 1 question" data-tooltip-running="Running"></button>';
    over(document.getElementById('b') as Element);
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    const lines = [...document.querySelectorAll<HTMLElement>('.tooltip-state')].map((line) => [line.dataset['mark'], line.textContent]);
    expect(lines).toEqual([['waiting', 'Waiting for you: 1 question'], ['running', 'Running']]);
  });

  it('shows nothing over an untitled control inside a titled container', () => {
    document.body.innerHTML = '<div id="o" title="Drag"><button id="b"></button></div>';
    over(document.getElementById('o') as Element);
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    expect(shown()).toEqual(['Drag']);
    over(document.getElementById('b') as Element);
    expect(shown()).toEqual([]);
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    expect(shown()).toEqual([]);
  });

  it('shows the container hint again after moving back onto its bare area', () => {
    document.body.innerHTML = '<div id="o" title="Drag"><button id="b" title="Close"></button></div>';
    over(document.getElementById('b') as Element);
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    over(document.getElementById('o') as Element);
    expect(shown()).toEqual([]);
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    expect(shown()).toEqual(['Drag']);
  });

  // jsdom draws no system tooltip, so these specs pin the attribute state a browser reads
  // instead: held back is no `title` and the text in `data-tooltip`; back is the `title` itself.
  describe("a container's title, held back from the system's tooltip (D-166)", () => {
    const ROW = 'T-0019 — Fix the tooltip\nsrc/app/tooltip.ts';
    const el = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
    const title = (node: Element): string | null => node.getAttribute('title');
    const hint = (node: Element): string | null => node.getAttribute('data-tooltip');
    /** The pointer moves from `from` to `to`; null is outside the window. */
    const move = (from: Element | null, to: Element | null): void => {
      if (from !== null) {
        from.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: to }));
      }
      if (to !== null) {
        over(to);
      }
    };
    /** A row of the Work panel: titled, with `inside` as what it holds. */
    const workRow = (inside: string): HTMLElement => {
      document.body.innerHTML = `<div id="row" title="${ROW}">${inside}</div>`;
      return el('row');
    };

    it('holds a titled container back while the pointer rests on its titled control', () => {
      const row = workRow('<button id="more" title="More actions"></button>');
      move(null, el('more'));
      expect([title(row), hint(row)]).toEqual([null, ROW]);
      expect([title(el('more')), hint(el('more'))]).toEqual([null, 'More actions']);
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
      expect(shown()).toEqual(['More actions']);
    });

    it("gives the control its title back on the row's bare area and draws the row's hint there", () => {
      const row = workRow('<button id="more" title="More actions"></button>');
      move(null, el('more'));
      expect([title(row), title(el('more'))]).toEqual([null, null]);
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
      move(el('more'), row);
      expect(title(el('more'))).toBe('More actions');
      expect([title(row), hint(row)]).toEqual([null, ROW]);
      expect(shown()).toEqual([]);
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
      expect(shown()).toEqual([ROW]);
    });

    it('puts every title back when the pointer leaves the row', () => {
      const row = workRow('<button id="more" title="More actions"></button>');
      const beside = document.createElement('p');
      document.body.append(beside);
      move(null, el('more'));
      move(el('more'), beside);
      expect([title(row), title(el('more'))]).toEqual([ROW, 'More actions']);
      move(beside, el('more'));
      expect([title(row), title(el('more'))]).toEqual([null, null]);
      move(el('more'), null);
      expect([title(row), title(el('more'))]).toEqual([ROW, 'More actions']);
    });

    it('gives one row its titles back when the pointer moves on to the next row', () => {
      document.body.innerHTML =
        '<div id="a" title="Row A"><button id="ba" title="Start with Paul"></button></div>' +
        '<div id="b" title="Row B"><button id="bb" title="More actions"></button></div>';
      move(null, el('ba'));
      move(el('ba'), el('bb'));
      expect([title(el('a')), title(el('ba'))]).toEqual(['Row A', 'Start with Paul']);
      expect([title(el('b')), title(el('bb'))]).toEqual([null, null]);
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
      expect(shown()).toEqual(['More actions']);
    });

    it('holds a container back over a control without a title and draws nothing', () => {
      const row = workRow('<button id="more"><svg id="glyph"></svg></button>');
      move(null, el('more'));
      expect([title(row), hint(row)]).toEqual([null, ROW]);
      over(el('glyph'));
      expect([title(row), hint(row)]).toEqual([null, ROW]);
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
      expect(shown()).toEqual([]);
      move(el('glyph'), null);
      expect([title(row), hint(row)]).toEqual([ROW, ROW]);
    });

    it('holds back every titled container up the tree', () => {
      document.body.innerHTML =
        '<section id="panel" title="Needs you — 3"><div id="row" title="Row"><button id="more"></button></div><p id="bare"></p></section>';
      move(null, el('more'));
      expect([title(el('panel')), title(el('row'))]).toEqual([null, null]);
      expect([hint(el('panel')), hint(el('row'))]).toEqual(['Needs you — 3', 'Row']);
      move(el('more'), el('bare'));
      expect([title(el('panel')), title(el('row'))]).toEqual([null, 'Row']);
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
      expect(shown()).toEqual(['Needs you — 3']);
      move(el('bare'), null);
      expect([title(el('panel')), title(el('row'))]).toEqual(['Needs you — 3', 'Row']);
    });

    it('follows a title its element gets anew while held back', () => {
      const row = workRow('<button id="more" title="More actions"></button>');
      move(null, el('more'));
      row.setAttribute('title', 'Row, renamed');
      over(el('more'));
      expect([title(row), hint(row)]).toEqual([null, 'Row, renamed']);
      row.setAttribute('title', 'Row, set while the pointer rests');
      move(el('more'), null);
      expect(title(row)).toBe('Row, set while the pointer rests');
    });

    it('keeps the titles held back through a click, a key press and a scroll', () => {
      const row = workRow('<button id="more" title="More actions"></button>');
      const fires: Array<[string, () => void]> = [
        ['a click', () => el('more').dispatchEvent(new Event('pointerdown', { bubbles: true }))],
        ['a key press', () => el('more').dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Tab' }))],
        ['a scroll', () => el('more').dispatchEvent(new Event('scroll'))],
      ];
      for (const [what, fire] of fires) {
        over(el('more'));
        vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
        expect(shown()).toEqual(['More actions']);
        fire();
        expect(shown(), what).toEqual([]);
        vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
        expect(shown(), what).toEqual([]);
        expect([title(row), title(el('more'))], what).toEqual([null, null]);
      }
      move(el('more'), null);
      expect([title(row), title(el('more'))]).toEqual([ROW, 'More actions']);
    });

    it('holds the titled ancestry of a focused control back until a key hides the tooltip', () => {
      const row = workRow('<button id="more" title="More actions"></button>');
      el('more').focus();
      expect([title(row), title(el('more'))]).toEqual([null, null]);
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
      expect(shown()).toEqual(['More actions']);
      el('more').dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Tab' }));
      expect(shown()).toEqual([]);
      expect([title(row), title(el('more'))]).toEqual([ROW, 'More actions']);
    });

    it('holds the titled ancestry of a focused control back until the focus leaves it', () => {
      const row = workRow('<button id="more" title="More actions"></button>');
      el('more').focus();
      expect([title(row), title(el('more'))]).toEqual([null, null]);
      el('more').blur();
      expect(shown()).toEqual([]);
      expect([title(row), title(el('more'))]).toEqual([ROW, 'More actions']);
    });

    it('keeps what the pointer holds back when the focus leaves', () => {
      const row = workRow('<button id="more" title="More actions"></button>');
      move(null, el('more'));
      el('more').focus();
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
      expect(shown()).toEqual(['More actions']);
      el('more').blur();
      expect(shown()).toEqual([]);
      expect([title(row), title(el('more'))]).toEqual([null, null]);
      move(el('more'), null);
      expect([title(row), title(el('more'))]).toEqual([ROW, 'More actions']);
    });

    it('gives the pointer its titles back while the focus keeps its own held', () => {
      document.body.innerHTML = `<div id="row" title="${ROW}"><button id="more" title="More actions"></button></div><button id="other" title="Save"></button>`;
      move(null, el('more'));
      el('other').focus();
      expect([title(el('other')), title(el('more')), title(el('row'))]).toEqual([null, null, null]);
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
      expect(shown()).toEqual(['Save']);
      move(el('more'), null);
      expect([title(el('more')), title(el('row'))]).toEqual(['More actions', ROW]);
      expect(title(el('other'))).toBeNull();
      el('other').blur();
      expect(title(el('other'))).toBe('Save');
    });

    it('writes nothing into an element that left the DOM while held back', () => {
      const row = workRow('<button id="more"></button>');
      move(null, el('more'));
      row.remove();
      over(document.body);
      expect([title(row), hint(row)]).toEqual([null, ROW]);
    });

    it('gives an element its title back when it is in the DOM again as the pointer leaves', () => {
      const row = workRow('<button id="more"></button>');
      move(null, el('more'));
      row.remove();
      document.body.append(row);
      over(document.body);
      expect([title(row), hint(row)]).toEqual([ROW, ROW]);
    });
  });
});
