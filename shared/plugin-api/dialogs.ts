/** What `ctx.app.pickFile` asks for. */
export interface PickFileOptions {
  readonly title?: string;
  /** Default `file`. A folder dialog can also make a new folder. */
  readonly kind?: 'file' | 'folder';
  readonly multiple?: boolean;
  readonly filters?: readonly { readonly name: string; readonly extensions: readonly string[] }[];
  /** The folder the dialog starts in. */
  readonly startIn?: string;
  /** The window that asked, as an `ipc.handle` handler gets it; without it the main window. */
  readonly windowId?: number;
}

/** What `ctx.app.ask` asks. */
export interface AskOptions {
  /** Default `question`. */
  readonly kind?: 'question' | 'warning';
  readonly message: string;
  readonly detail?: string;
  readonly buttons: readonly string[];
  /** The place in `buttons` that Enter, Escape and closing the dialog answer: always the harmless one. */
  readonly cancel: number;
  /** The window that asked, as an `ipc.handle` handler gets it; without it the main window. */
  readonly windowId?: number;
}
