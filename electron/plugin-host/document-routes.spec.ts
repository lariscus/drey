import { describe, expect, it } from 'vitest';
import type { DocumentRoute } from '../../shared/plugin-api';
import { DocumentRoutes } from './document-routes';

function route(owned: boolean, title: DocumentRoute['title']): DocumentRoute {
  return {
    owns: () => owned,
    save: () => Promise.reject(new Error('not used')),
    ...(title === undefined ? {} : { title }),
  };
}

describe('DocumentRoutes.titleOf (SDK 1.51)', () => {
  it('asks a route that does not own the document', () => {
    const routes = new DocumentRoutes();
    routes.set('tickets', 'Tickets', route(false, () => 'T-0017 · A title'));
    expect(routes.titleOf('v', 'tickets/20-prioritized/T-0017.md', '')).toBe('T-0017 · A title');
  });

  it('takes the first route that names the document; none keeps the file name', () => {
    const routes = new DocumentRoutes();
    expect(routes.titleOf('v', 'a.md', '')).toBeNull();
    routes.set('a', 'A', route(false, undefined));
    routes.set('b', 'B', route(false, () => null));
    expect(routes.titleOf('v', 'a.md', '')).toBeNull();
    routes.set('c', 'C', route(false, () => 'C names it'));
    expect(routes.titleOf('v', 'a.md', '')).toBe('C names it');
  });

  it('a route whose title throws does not fail the read, and the next one still answers', () => {
    const routes = new DocumentRoutes();
    routes.set('a', 'A', route(false, () => {
      throw new Error('boom');
    }));
    expect(routes.titleOf('v', 'a.md', '')).toBeNull();
    routes.set('b', 'B', route(false, () => 'B names it'));
    expect(routes.titleOf('v', 'a.md', '')).toBe('B names it');
  });

  it('a title does not make the document refused: only owning does', () => {
    const routes = new DocumentRoutes();
    routes.set('tickets', 'Tickets', route(false, () => 'A title'));
    expect(routes.refusal('v', 'a.md')).toBeNull();
  });
});

describe('DocumentRoutes by absolute path (SDK 1.121, req-725)', () => {
  const save = (): Promise<never> => Promise.reject(new Error('not used'));
  const fileRoute = (owned: string, extra: Partial<DocumentRoute> = {}): DocumentRoute => ({
    owns: () => false,
    save,
    ownsFile: (absolutePath) => absolutePath === owned,
    saveFile: save,
    fileTitle: (absolutePath) => (absolutePath === owned ? 'T-0017 · A title' : null),
    ...extra,
  });

  it('finds the route that owns a file outside the vaults, and names it', () => {
    const routes = new DocumentRoutes();
    routes.set('tickets', 'Tickets', fileRoute('/store/tickets/t/0000/t-17/ticket.md'));
    expect(routes.fileRouteFor('/store/tickets/t/0000/t-17/ticket.md')?.label).toBe('Tickets');
    expect(routes.fileRouteFor('/store/README.md')).toBeNull();
    expect(routes.fileTitleOf('/store/tickets/t/0000/t-17/ticket.md', '')).toBe('T-0017 · A title');
    expect(routes.fileTitleOf('/store/README.md', '')).toBeNull();
  });

  it('a route without saveFile claims no file, and one that throws claims nothing', () => {
    const routes = new DocumentRoutes();
    routes.set('a', 'A', { owns: () => false, save, ownsFile: () => true });
    routes.set('b', 'B', fileRoute('/x.md', { ownsFile: () => {
      throw new Error('boom');
    } }));
    expect(routes.fileRouteFor('/x.md')).toBeNull();
  });

  it('a route whose read-only answers throw marks nothing', () => {
    const boom = (): never => {
      throw new Error('boom');
    };
    const routes = new DocumentRoutes();
    routes.set('a', 'A', fileRoute('/x.xaml', { readOnlyFile: boom, readOnlyRoot: boom }));
    expect(routes.readOnlyFileOf('/x.xaml')).toBe(false);
    expect(routes.readOnlyRootOf('/x.xaml')).toBeNull();
  });

  it('a route of SDK 1.44 (vault paths only) still works for vault documents and claims no file', () => {
    const routes = new DocumentRoutes();
    routes.set('old', 'Old', route(true, undefined));
    expect(routes.routeFor('v', 'a.md')?.label).toBe('Old');
    expect(routes.fileRouteFor('/a.md')).toBeNull();
  });
});
