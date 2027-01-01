# Third-party notices

Third-party work in this repository, adapted texts and copied code or data, with
the notice its licence asks for. The licences of everything a build of the app
ships, the npm packages included, are in `src/assets/licenses.json` (the app
shows them under Settings, About).

A build also carries the TypeScript compiler (Apache-2.0, Microsoft Corporation),
which reads code for the architecture facts. Its `LICENSE.txt` and
`ThirdPartyNoticeText.txt` lie beside it in `dist-electron/code-facts/typescript/`.
It carries the type checker of Go with the declarations of its standard library
(BSD-3-Clause, The Go Authors) in `dist-electron/code-facts/go/`, and the compiler Roslyn with the
runtime and the reference assemblies of .NET (MIT, .NET Foundation and Contributors) in
`dist-electron/code-facts/csharp/`; their licences and notices lie in the same folders.
It carries PDF.js (Apache-2.0, Mozilla Foundation) inside
`dist-electron/electron/pdf-text/pdf-program.js` and beside the page that draws the pages of a
PDF, in `dist-electron/picture-desk/`, with its decoders OpenJPEG, PDFium JBIG2 and qcms; the
licence texts are in the list named above.

## Code and data copied into the repository

| What | Where | Licence and notice |
|---|---|---|
| Lucide icon path data | `src/app/icons/icon.ts`, `shared/markdown/callouts.ts` and the plugins' own glyphs | ISC, parts from Feather under MIT, [lucide.LICENSE.txt](scripts/licences/lucide.LICENSE.txt) |
| three.js | `plugins/model-viewer/renderer/three.bundle.mjs` | MIT, [three.LICENSE.txt](plugins/model-viewer/renderer/three.LICENSE.txt) |
| fflate, inside the three.js bundle | the same file | MIT, [fflate.LICENSE.txt](plugins/model-viewer/renderer/fflate.LICENSE.txt) |
| The voice Anna, made from VCTK and Pocket TTS | `plugins/voice/native/anna.spk` | CC BY 4.0, [LICENSE-anna.txt](plugins/voice/native/LICENSE-anna.txt) |
| gemoji emoji names | `shared/markdown/emoji-table.ts` | MIT (below), Copyright (c) 2014 Titus Wormer |

## Packages without a licence text of their own

- **franc-min** (MIT): the text comes from its repository,
  [franc-min.LICENSE.txt](scripts/licences/franc-min.LICENSE.txt).
- **lazy-val** (MIT according to its `package.json`, author Vladimir Krivosheev):
  neither the package nor its repository holds a licence text, and the list in the
  app says so.

## MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
