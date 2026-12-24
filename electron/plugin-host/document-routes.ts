import type { DocumentRoute } from '../../shared/plugin-api';

/**
 * The base-owned registry of document routes (SDK 1.44, E14-4c): a plugin
 * claims documents it writes through its own engine (the tickets plugin's
 * dricket checkout). `NoteManager` hands the editor's save of such a document
 * to the route; `VaultManager` refuses every other mutation of it. Plugins
 * never talk to each other; the host is the only broker (ADR-0044).
 */
export class DocumentRoutes {
  /** pluginId -> route and the plugin's display name; one route per plugin. */
  private readonly routes = new Map<string, { route: DocumentRoute; label: string }>();

  set(pluginId: string, label: string, route: DocumentRoute): void {
    this.routes.set(pluginId, { route, label });
  }

  clearPlugin(pluginId: string): void {
    this.routes.delete(pluginId);
  }

  /** Drops the plugin's route only while it is still `route` (a replaced route stays). */
  clearRoute(pluginId: string, route: DocumentRoute): void {
    if (this.routes.get(pluginId)?.route === route) {
      this.routes.delete(pluginId);
    }
  }

  /** The route that owns the document, or null. First claim wins a collision. */
  routeFor(vaultId: string, path: string): { route: DocumentRoute; label: string } | null {
    for (const entry of this.routes.values()) {
      if (entry.route.owns(vaultId, path)) {
        return entry;
      }
    }
    return null;
  }

  /**
   * What this document is called on screen, or null: no route names it, or a title
   * failed. Every route is asked, not only an owner: a route may name files it does not
   * route (the tickets plugin's files store).
   */
  titleOf(vaultId: string, path: string, content: string): string | null {
    for (const entry of this.routes.values()) {
      try {
        const title = entry.route.title?.(vaultId, path, content) ?? null;
        if (title !== null) {
          return title;
        }
      } catch {
        // A read never fails over a label.
      }
    }
    return null;
  }

  /** The route that owns an out-of-vault file (SDK 1.121, req-725), or null. First claim wins. */
  fileRouteFor(absolutePath: string): { route: DocumentRoute; label: string } | null {
    for (const entry of this.routes.values()) {
      try {
        if (entry.route.ownsFile?.(absolutePath) === true && entry.route.saveFile !== undefined) {
          return entry;
        }
      } catch {
        // A route that fails to answer claims nothing.
      }
    }
    return null;
  }

  /**
   * SDK 1.179: whether the route that owns the out-of-vault file marks it read-only. A route that throws marks
   * nothing (the claim then keeps the extensions of an OS launch, and the file is not served as code).
   */
  readOnlyFileOf(absolutePath: string): boolean {
    const owner = this.fileRouteFor(absolutePath);
    try {
      return owner?.route.readOnlyFile?.(absolutePath) === true;
    } catch {
      return false;
    }
  }

  /** SDK 1.179: the real folder the read-only claim of the file is held to, or null (none given, or a throw). */
  readOnlyRootOf(absolutePath: string): string | null {
    const owner = this.fileRouteFor(absolutePath);
    try {
      const root = owner?.route.readOnlyRoot?.(absolutePath) ?? null;
      return typeof root === 'string' && root !== '' ? root : null;
    } catch {
      return null;
    }
  }

  /** What an out-of-vault file is called on screen, or null (SDK 1.121). */
  fileTitleOf(absolutePath: string, content: string): string | null {
    for (const entry of this.routes.values()) {
      try {
        const title = entry.route.fileTitle?.(absolutePath, content) ?? null;
        if (title !== null) {
          return title;
        }
      } catch {
        // A read never fails over a label.
      }
    }
    return null;
  }

  /** SDK 1.222: why no tool may change `path`, or null. Every route is asked, not only an owner; one that throws closes. */
  closedToTools(vaultId: string, path: string, absolutePath: string): string | null {
    for (const { route, label } of this.routes.values()) {
      let closed: boolean;
      try {
        closed = route.closedToTools?.(vaultId, path, absolutePath) === true;
      } catch {
        closed = true;
      }
      if (closed) {
        return `Error: ${path} holds settings of ${label}, which tools do not change, move or delete. The user can change them in Settings. Nothing was changed.`;
      }
    }
    return null;
  }

  /** Why a document may not be changed by a plain vault write, or null when it may. */
  refusal(vaultId: string, path: string): string | null {
    const owner = this.routeFor(vaultId, path);
    return owner === null ? null : `${path} is managed by ${owner.label} and cannot be changed here.`;
  }
}
