import { DEFAULT_INFO_EXTENSIONS, VIEWER_EXTENSIONS, classify, normalizeExtensions } from '../shared/formats';

/**
 * Extensions the system runs or installs instead of showing. The user's list of info-card extensions decides what the
 * plugin shows, but that list is a setting the window writes, so none of these is handed over even when it is on it. No
 * such list is complete: what bounds the rest is `isOwnKind` and the question for every other kind.
 */
const RUNNABLE = new Set(
  [
    // Windows: programs, installers, scripts, shortcuts and files that carry a command
    'exe com scr pif bat cmd ps1 psm1 psd1 ps1xml psc1 vbs vbe vb js jse vbscript mjs cjs ws wsf wsh wsc sct hta cpl msc msi msp mst msu msix msixbundle cdxml xbap',
    'appx appxbundle appinstaller application appref-ms gadget lnk url website scf inf ins isp reg job jar jnlp dll ocx sys drv ax xll',
    'chm hlp library-ms search-ms searchconnector-ms settingcontent-ms diagcab diagpkg theme themepack rdp ahk iso img vhd vhdx shb shs vsix vsto wsb udl oqy iqy',
    // Office files that carry macros
    'docm dotm xlsm xltm xlam xlsb xla xlm wll pptm potm ppam ppsm sldm ppa accdb accde mdb mde ade adp',
    // macOS and Linux
    'app command tool workflow action terminal scpt scptd applescript osax pkg mpkg dmg desktop run appimage deb rpm flatpakref snap apk air sh bash zsh fish ksh csh',
    // interpreters present on many machines
    'py pyw pyz pyzw pyc rb pl pm php lua tcl',
  ]
    .join(' ')
    .split(' ')
    .map((extension) => `.${extension}`),
);

/** The kinds the plugin knows itself; any other one is opened only after the user agreed in a dialog. */
export function isOwnKind(extension: string): boolean {
  return DEFAULT_INFO_EXTENSIONS.includes(extension) || (VIEWER_EXTENSIONS as readonly string[]).includes(extension);
}

/** Whether the system's default program may get this file: a kind the plugin shows, and nothing that would run. */
export function mayOpenInDefault(file: string, infoExtensions: unknown, platform: NodeJS.Platform = process.platform): boolean {
  // On Windows `a.exe:b.glb` is a second stream of a.exe, not a model.
  if (platform === 'win32' && file.includes(':')) {
    return false;
  }
  const name = file.toLowerCase();
  if ([...RUNNABLE].some((extension) => name.endsWith(extension))) {
    return false;
  }
  const shown = Array.isArray(infoExtensions) ? normalizeExtensions(infoExtensions.filter((item): item is string => typeof item === 'string')) : DEFAULT_INFO_EXTENSIONS;
  return classify(file, shown) !== null;
}
