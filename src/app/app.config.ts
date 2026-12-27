import {
  ApplicationConfig,
  ErrorHandler,
  Injector,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
  inject,
} from '@angular/core';
import { LoggingErrorHandler } from './services/log.service';
import { PluginHostService } from './plugin-host';
import { registerCommentsEditor } from './comments';
import { registerChanges } from './changes';
import { registerLookCard } from './conversation';
import { FileOperationsService } from './dock';
import { SkillRemover } from './skill-list';
import { registerSkills } from './skills';
import { registerChangesView, registerProposals } from './changes-view';
import { WorkspaceService } from './workspace';

/**
 * The plugin host brings the views and the docks with it, and these read the layout of the open workspace as they are
 * made: so the workspace is known first.
 */
async function loadPlugins(): Promise<void> {
  const injector = inject(Injector);
  await inject(WorkspaceService).ready;
  await injector.get(PluginHostService).loadAll();
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Mirror uncaught renderer errors into the main-process log file.
    { provide: ErrorHandler, useClass: LoggingErrorHandler },
    // The plugin host gates Angular bootstrap (ADR-0044): settings-page and
    // doc-kind registrations must be complete before the menus derive their
    // rows or `SessionService.restore()` needs a plugin doc kind. The docks
    // stand before that and place each panel as it registers.
    provideAppInitializer(loadPlugins),
    // Comment highlights on every document surface (ADR-0113, a base editor extension).
    provideAppInitializer(() => registerCommentsEditor()),
    // What the assistant changed in a note, drawn in place.
    provideAppInitializer(() => registerChangesView()),
    // Which changes those are, and the line in the chat.
    provideAppInitializer(() => registerChanges()),
    provideAppInitializer(() => registerLookCard()),
    // What waits in the comment files for his word, in the text.
    provideAppInitializer(() => registerProposals()),
    // The owner's skills among the open notes.
    provideAppInitializer(() => registerSkills()),
    { provide: SkillRemover, useExisting: FileOperationsService },
  ],
};
