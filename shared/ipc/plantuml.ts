/**
 * IPC contract, PlantUML part (req-654c) (`shared/ipc-api.ts` is the barrel).
 *
 * Drey renders PlantUML with the installed `plantuml.jar` under the
 * installed Java, as a child process of the main process — no PlantUML
 * server, nothing leaves the machine (ADR-0063, ADR-0066). Without either,
 * the renderer shows the source.
 */

/** What the renderer is missing, when it cannot draw. */
export type PlantUmlMissing = 'java' | 'jar';

/** The answer of one render. */
export type PlantUmlRender =
  /** The diagram as SVG markup (show it as an image, never as live DOM). */
  | { readonly kind: 'svg'; readonly svg: string }
  /** Java or `plantuml.jar` was not found: show the source. */
  | { readonly kind: 'unavailable'; readonly missing: PlantUmlMissing }
  /** The process failed without a diagram (a crash, a broken jar): show the source and the message. */
  | { readonly kind: 'error'; readonly message: string }
  /** The caller cancelled the request (the widget left the screen, the user stopped it). */
  | { readonly kind: 'cancelled' };

/** Where the renderer found its two programs, `null` for one it did not find. */
export interface PlantUmlStatus {
  readonly java: string | null;
  readonly jar: string | null;
}

/** Rendering PlantUML through the main process. */
export interface PlantUmlIpc {
  /**
   * Renders one PlantUML source (a source without `@start…` is wrapped in
   * `@startuml` / `@enduml`). `requestId` is the caller's, so it can cancel.
   * No timeout: the render runs until it ends or is cancelled (ADR-0014's
   * rule for long work); it runs in a child process, so a hung render never
   * blocks the window. Never rejects.
   */
  renderPlantUml(requestId: string, source: string): Promise<PlantUmlRender>;

  /** Cancels a render; its promise answers `cancelled`. The process stops once nobody waits for it. */
  cancelPlantUml(requestId: string): Promise<void>;

  /** Where Java and `plantuml.jar` were found under the current settings (Settings → Appearance). */
  plantUmlStatus(): Promise<PlantUmlStatus>;

  /** A file picker for `plantuml.jar` or the Java program; the chosen path, or `null` when cancelled. */
  pickPlantUmlFile(which: 'jar' | 'java'): Promise<string | null>;
}
