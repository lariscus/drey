import { Injectable, inject, signal } from '@angular/core';
import { licenceTextsOf, type LicenceText } from '../../../shared/licence-texts';
import { PluginCatalogService } from './plugin-catalog.service';
import { pluginFileUrl } from './plugin-file-url';

export interface PluginLicences {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  /** An entry without a text is a file the package names and does not hold. */
  readonly entries: readonly LicenceText[];
}

/** The open-source licences the plugins bring (`licenses` of a manifest), for Settings → About. Also of plugins that are off. */
@Injectable({ providedIn: 'root' })
export class PluginLicencesService {
  private readonly catalog = inject(PluginCatalogService);
  readonly plugins = signal<readonly PluginLicences[]>([]);

  async load(): Promise<void> {
    const named = this.catalog.plugins().filter(({ manifest }) => (manifest.licenses ?? []).length > 0);
    this.plugins.set(
      await Promise.all(
        named.map(async ({ id, name, version, manifest }) => ({
          id, name, version,
          entries: (await Promise.all(manifest.licenses!.map((path) => this.read(id, path)))).flat(),
        })),
      ),
    );
  }

  private async read(id: string, path: string): Promise<readonly LicenceText[]> {
    const response = await fetch(pluginFileUrl(id, path)).catch(() => null);
    return licenceTextsOf(path, response?.ok === true ? await response.text() : '');
  }
}
