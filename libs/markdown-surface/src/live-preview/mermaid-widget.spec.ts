import { MermaidWidget, mermaidConfigFor } from './mermaid-widget';

/** Mermaid needs a real page to measure in; what it is set up with and when it draws is what counts here. */
const mermaid = vi.hoisted(() => ({ theme: '', drawn: 0 }));
vi.mock('mermaid', () => ({
  default: {
    initialize: (config: { theme: string }) => (mermaid.theme = config.theme),
    render: async () => ({ svg: `<svg data-look="${mermaid.theme}" data-n="${++mermaid.drawn}"></svg>` }),
  },
}));

describe('a Mermaid diagram and the mode on screen', () => {
  const html = document.documentElement;
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
  const look = (dom: HTMLElement): (string | null)[] => [...dom.querySelectorAll('.lp-mermaid-svg svg')].map((svg) => svg.getAttribute('data-look'));

  afterEach(() => {
    delete html.dataset['theme'];
    document.body.replaceChildren();
  });

  it('is configured dark on Dark and light on Light', () => {
    html.dataset['theme'] = 'dark';
    expect(mermaidConfigFor(document.body)).toMatchObject({ theme: 'dark', darkMode: true, securityLevel: 'strict' });
    html.dataset['theme'] = 'light';
    expect(mermaidConfigFor(document.body)).toMatchObject({ theme: 'default', darkMode: false, securityLevel: 'strict' });
  });

  it('is drawn again when the mode changes while it is shown, with one zoom button for the new drawing', async () => {
    html.dataset['theme'] = 'light';
    const zoomed: string[] = [];
    const dom = document.body.appendChild(new MermaidWidget('graph TD', (url) => zoomed.push(url)).toDOM());
    await vi.waitFor(() => expect(look(dom)).toEqual(['default']));

    html.dataset['theme'] = 'dark';
    await vi.waitFor(() => expect(look(dom)).toEqual(['dark']));
    expect(dom.querySelectorAll('.lp-mermaid-lens')).toHaveLength(1);
    dom.querySelector<HTMLElement>('.lp-mermaid-lens')!.click();
    expect(decodeURIComponent(zoomed[0] ?? '')).toContain('data-look="dark"');

    const drawn = mermaid.drawn;
    html.dataset['theme'] = 'dark'; // written again, not changed
    await settle();
    expect(mermaid.drawn).toBe(drawn);
  });
});
