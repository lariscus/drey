/**
 * A site asks for a certificate of the owner's. Unasked, Electron sends the first there is, and a certificate names him.
 * So Drey takes every such question from its start on and sends none, for a page, a worker or a request of its own. Only
 * the plugin that owns his web tabs may take one over (`ctx.app.answerClientCertificates`), and it asks him.
 */
import { app, type WebContents } from 'electron';
import type { TakeCertificateRequest } from '../shared/plugin-api';

/** The one plugin whose tabs show web pages. */
const OWNER = 'browser';

export class ClientCertificateDoor {
  private taker: TakeCertificateRequest | null = null;

  /** Before any window. */
  listen(): void {
    app.on('select-client-certificate', (event, page: WebContents | null, url, list, send) => {
      event.preventDefault();
      if (page === null || !this.isTaken({ page, url, list, send })) {
        send();
      }
    });
  }

  register(pluginId: string, take: TakeCertificateRequest): () => void {
    if (pluginId !== OWNER) {
      throw new Error(`ctx.app.answerClientCertificates: only the plugin "${OWNER}" asks for certificates, not "${pluginId}"`);
    }
    this.taker = take;
    return () => {
      if (this.taker === take) {
        this.taker = null;
      }
    };
  }

  private isTaken(request: Parameters<TakeCertificateRequest>[0]): boolean {
    try {
      return this.taker?.(request) === true;
    } catch {
      return false;
    }
  }
}
