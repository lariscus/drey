// The third-party software in a Drey build that license-checker does not see
// among the production dependencies: vendored or generated code, and binaries
// the app carries. generate-licenses.mjs adds these entries to the manifest
// the "About" settings pane shows, so a regeneration keeps them. Texts come
// from files of the checkout wherever there is one: beside the vendored code, or
// in scripts/licences/, fetched once from the project where its package has none.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isLicenceText } from './bundled-licenses.mjs';

/** npm packages that come without their licence text; it was fetched from the project's repository. */
const FETCHED_TEXTS = { 'franc-min': 'scripts/licences/franc-min.LICENSE.txt' };

/** npm packages whose project publishes no licence text anywhere. The list says so; it shows no text the author never wrote. */
const NO_TEXT = {
  'lazy-val': 'Neither the package nor its repository holds a licence text. Its package.json names the MIT License; the author is Vladimir Krivosheev.\n',
};

/** @param {string} root the repository root */
export function vendoredLicenses(root) {
  return [drawio(root), conpty(root), three(root), fflate(root), gemoji(root), lucide(root), typescript(root), go(root), dotnet(root), pdfjs(root), insidePlaywright(root), ...pdfDecoders(root)];
}

/**
 * The manifest from what license-checker found, or from an older manifest: the entries above in today's form and the
 * texts the packages lack. The same input gives the same bytes.
 */
export function manifestOf(root, packages) {
  const vendored = vendoredLicenses(root);
  const names = new Set(vendored.map(({ name }) => name));
  const list = packages
    .filter(({ name }) => !names.has(name))
    .map((dep) => (isLicenceText(dep.licenseText) ? dep : { ...dep, licenseText: ownTextOf(root, dep) }))
    .concat(vendored)
    .sort((a, b) => a.name.localeCompare(b.name));
  return { count: list.length, packages: list };
}

function ownTextOf(root, { name, licenseText }) {
  return FETCHED_TEXTS[name] === undefined ? (NO_TEXT[name] ?? licenseText) : textOf(root, FETCHED_TEXTS[name]);
}

/** A file of the checkout with `\n` line ends, so the manifest does not depend on the checkout's. */
function textOf(root, path) {
  return readFileSync(resolve(root, path), 'utf8').replace(/\r\n/g, '\n');
}

function jsonOf(root, path) {
  return JSON.parse(textOf(root, path));
}

function entry(name, version, license, repository, publisher, licenseText) {
  return { name, version, license, repository, publisher, licenseText };
}

/**
 * The draw.io web app the diagrams plugin embeds (ADR-0064), fetched by
 * fetch-drawio.mjs. A fixed text, not the fetched file, so the list is the
 * same with and without it.
 */
function drawio(root) {
  return entry(
    'draw.io (bundled diagram editor)',
    jsonOf(root, 'plugins/drawio/drawio-version.json').version,
    'Apache-2.0',
    'https://github.com/jgraph/drawio',
    'JGraph Ltd / draw.io AG',
    'Licensed under the Apache License, Version 2.0. The full text ships with the ' +
      'app next to the editor files (plugins/drawio/webapp/LICENSE) and is available ' +
      'at https://www.apache.org/licenses/LICENSE-2.0\n\n' +
      'draw.io is a registered trademark of draw.io AG. Drey is not affiliated with, ' +
      'endorsed by or sponsored by draw.io.\n',
  );
}

/**
 * The ConPTY binaries node-pty bundles (microsoft/terminal, MIT), shipped
 * unpacked beside it in a folder named after their release (ADR-0122).
 */
function conpty(root) {
  const dir = resolve(root, 'node_modules/node-pty/third_party/conpty');
  const version = existsSync(dir)
    ? (readdirSync(dir).find((name) => /^\d+\.\d+\.\d+$/.test(name)) ?? 'bundled')
    : 'bundled';
  return entry(
    'Windows Terminal ConPTY (conpty.dll, OpenConsole.exe; bundled with node-pty)',
    version,
    'MIT',
    'https://github.com/microsoft/terminal',
    'Microsoft Corporation',
    'MIT License\n\nCopyright (c) Microsoft Corporation. All rights reserved.\n\n' +
      'Permission is hereby granted, free of charge, to any person obtaining a copy of this ' +
      'software and associated documentation files (the "Software"), to deal in the Software ' +
      'without restriction, including without limitation the rights to use, copy, modify, ' +
      'merge, publish, distribute, sublicense, and/or sell copies of the Software, and to ' +
      'permit persons to whom the Software is furnished to do so, subject to the following ' +
      'conditions:\n\nThe above copyright notice and this permission notice shall be included ' +
      'in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED ' +
      '"AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED ' +
      'TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND ' +
      'NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY ' +
      'CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR ' +
      'OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR ' +
      'OTHER DEALINGS IN THE SOFTWARE.\n',
  );
}

/** The three.js bundle of the 3D model viewer, vendored with its licence file. */
function three(root) {
  const pin = jsonOf(root, 'plugins/model-viewer/three-version.json');
  return entry(
    'three.js (bundled with the 3D models plugin)',
    pin.version,
    pin.licence,
    'https://github.com/mrdoob/three.js',
    'three.js authors',
    textOf(root, 'plugins/model-viewer/renderer/three.LICENSE.txt'),
  );
}

/** fflate, inside the three.js bundle (FBXLoader). The bundle's header names the version, the licence lies beside it. */
function fflate(root) {
  const bundle = textOf(root, 'plugins/model-viewer/renderer/three.bundle.mjs');
  const notice = /\/\*!\s*fflate -[\s\S]*?version ([\d.]+)\s*\*\//.exec(bundle);
  if (!notice) {
    throw new Error('The three.js bundle no longer carries the fflate notice');
  }
  return entry(
    'fflate (inside the three.js bundle)',
    notice[1],
    'MIT',
    'https://github.com/101arrowz/fflate',
    'Arjun Barrett',
    textOf(root, 'plugins/model-viewer/renderer/fflate.LICENSE.txt'),
  );
}

/** The data of `shared/markdown/emoji-table.ts`, generated from the gemoji package. */
function gemoji(root) {
  return entry(
    'gemoji (emoji shortcode table)',
    jsonOf(root, 'node_modules/gemoji/package.json').version,
    'MIT',
    'https://github.com/wooorm/gemoji',
    'Titus Wormer',
    textOf(root, 'node_modules/gemoji/license'),
  );
}

/** The icon path data copied into the app and the plugins (`src/app/icons/icon.ts`). */
function lucide(root) {
  return entry('Lucide (icon path data)', 'vendored', 'ISC AND MIT', 'https://github.com/lucide-icons/lucide', null, textOf(root, 'scripts/licences/lucide.LICENSE.txt'));
}

/** Inside the program that reads PDFs (`scripts/bundle-pdf-program.mjs`) and beside the page that draws them (`scripts/bundle-preload.mjs`); for the checkout itself it is only a tool. */
function pdfjs(root) {
  const { version, license } = jsonOf(root, 'node_modules/pdfjs-dist/package.json');
  return entry('PDF.js (reads and draws PDFs)', version, license, 'https://github.com/mozilla/pdf.js', 'Mozilla Foundation', textOf(root, 'node_modules/pdfjs-dist/LICENSE').replace(/^\n+/, ''));
}

/** The decoders, the tables of characters and the fonts that come with PDF.js, each with the licence of what it was built from. */
function pdfDecoders(root) {
  const { version } = jsonOf(root, 'node_modules/pdfjs-dist/package.json');
  const text = (name) => textOf(root, `node_modules/pdfjs-dist/${name.includes('/') ? name : `wasm/LICENSE_${name}`}`).trim();
  const decoder = (name, license, repository, publisher, ...texts) => entry(name, `with PDF.js ${version}`, license, repository, publisher, `${texts.map(text).join('\n\n')}\n`);
  return [
    decoder('OpenJPEG (decodes pages of PDFs)', 'BSD-2-Clause', 'https://github.com/uclouvain/openjpeg', 'Universite catholique de Louvain', 'OPENJPEG', 'PDFJS_OPENJPEG'),
    decoder('PDFium JBIG2 (decodes pages of PDFs)', 'BSD-3-Clause AND Apache-2.0', 'https://pdfium.googlesource.com/pdfium', 'The PDFium Authors', 'JBIG2', 'PDFJS_JBIG2'),
    decoder('qcms (colours of pages of PDFs)', 'MIT', 'https://github.com/FirefoxGraphics/qcms', 'Mozilla Corporation', 'QCMS', 'PDFJS_QCMS'),
    decoder('Adobe CMap resources (characters of PDFs in Japanese, Chinese and Korean)', 'BSD-3-Clause', 'https://github.com/adobe-type-tools/cmap-resources', 'Adobe Systems Incorporated', 'cmaps/LICENSE'),
    decoder('Foxit fonts (signs in PDFs)', 'BSD-3-Clause', 'https://pdfium.googlesource.com/pdfium', 'The PDFium Authors', 'standard_fonts/LICENSE_FOXIT'),
  ];
}

/** The compiler beside the reader of code (`scripts/bundle-code-facts.mjs`); for the checkout itself it is only a tool. */
function typescript(root) {
  const { version, license } = jsonOf(root, 'node_modules/typescript/package.json');
  const texts = ['LICENSE.txt', 'ThirdPartyNoticeText.txt'].map((file) => textOf(root, `node_modules/typescript/${file}`).trim());
  return entry('TypeScript (reads code for the architecture facts)', version, license, 'https://github.com/microsoft/TypeScript', 'Microsoft Corporation', `${texts.join('\n\n')}\n`);
}

/** The type checker and the runtime of Go inside its reader, and the declarations of its standard library (`scripts/build-code-readers.mjs`). */
function go(root) {
  const [, version] = /^go (\S+)$/m.exec(textOf(root, 'packages/code-facts/readers/go/go.mod'));
  return entry('Go (reads Go code for the architecture facts)', version, 'BSD-3-Clause', 'https://github.com/golang/go', 'The Go Authors', textOf(root, 'scripts/licences/go.LICENSE.txt'));
}

/** Roslyn, the runtime of .NET and its reference assemblies, inside the reader of C#. */
function dotnet(root) {
  const [, version] = /CodeAnalysis\.CSharp" Version="\[(.+?)\]"/.exec(textOf(root, 'packages/code-facts/readers/csharp/csharp.csproj'));
  const text = `${textOf(root, 'scripts/licences/dotnet.LICENSE.txt').trim()}\n\nThe notices of the software .NET itself carries ship beside it (dist-electron/code-facts/csharp/THIRD-PARTY-NOTICES.TXT).\n`;
  return entry('.NET and its compiler Roslyn (read C# code for the architecture facts)', `Roslyn ${version}`, 'MIT', 'https://github.com/dotnet/roslyn', '.NET Foundation and Contributors', text);
}

/** The packages whose code playwright-core carries inside its own files; it names them beside those files. */
function insidePlaywright(root) {
  const { version, license } = jsonOf(root, 'node_modules/playwright-core/package.json');
  const texts = ['NOTICE', 'lib/utilsBundle.js.LICENSE', 'lib/serverRegistry.js.LICENSE'].map((file) => textOf(root, `node_modules/playwright-core/${file}`).trim());
  return entry('Playwright notices (packages inside playwright-core)', version, license, 'https://github.com/microsoft/playwright', 'Microsoft Corporation', `${texts.join('\n\n')}\n`);
}
