import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { resolveVaultLink } from '../../../shared/vault-link';
import { imagePaste, ImagePasteConfig } from './image-paste';

/** A minimal stand-in for a pasted/dropped `File`. */
function fakeFile(type = 'image/png', name = 'shot.png'): File {
  return {
    type,
    name,
    size: 4,
    arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
    text: async () => 'file contents',
  } as unknown as File;
}
const fakeImage = fakeFile;

/**
 * A fake clipboard/drag payload. `files` populate `items`/`files`; `data`
 * is the `getData(type)` map (`text/uri-list`, `application/x-drey-vault-path`, …).
 */
function transfer(files: File[], data: Record<string, string> = {}): DataTransfer {
  return {
    items: files.map((file) => ({ kind: 'file', type: file.type, getAsFile: () => file })),
    files,
    types: [...(files.length ? ['Files'] : []), ...Object.keys(data)],
    getData: (type: string) => data[type] ?? '',
  } as unknown as DataTransfer;
}

function mount(doc: string, config: ImagePasteConfig): EditorView {
  return new EditorView({
    state: EditorState.create({ doc, extensions: [imagePaste(config)] }),
    parent: document.body,
  });
}

function firePaste(view: EditorView, data: DataTransfer): void {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: data });
  view.contentDOM.dispatchEvent(event);
}

function fireDrop(view: EditorView, data: DataTransfer, altKey = false): Event {
  const event = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'altKey', { value: altKey });
  Object.defineProperty(event, 'dataTransfer', { value: data });
  Object.defineProperty(event, 'clientX', { value: 0 });
  Object.defineProperty(event, 'clientY', { value: 0 });
  view.contentDOM.dispatchEvent(event);
  return event;
}

/** Two microtask hops: `file.arrayBuffer()` then `config.save()`. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('imagePaste', () => {
  let view: EditorView | undefined;

  afterEach(() => {
    view?.destroy();
    view = undefined;
  });

  it('inserts a link to the saved path and clears the placeholder', async () => {
    const calls: Array<{ ext: string; bytes: number }> = [];
    view = mount('# note\n', {
      save: async (bytes, ext) => {
        calls.push({ ext, bytes: bytes.length });
        return 'attachments/2026-09-08-120000-abcdef.png';
      },
    });
    view.dispatch({ selection: { anchor: view.state.doc.length } });

    firePaste(view, transfer([fakeImage()]));
    await settle();

    expect(calls).toEqual([{ ext: 'png', bytes: 4 }]);
    const text = view.state.doc.toString();
    expect(text).toContain('![](attachments/2026-09-08-120000-abcdef.png)');
    expect(text).not.toContain('uploading:');
  });

  it('reports a save failure and rolls the placeholder back out', async () => {
    const errors: string[] = [];
    view = mount('# note\n', {
      save: () => Promise.reject(new Error('No vault is active.')),
      onError: (message) => errors.push(message),
    });
    view.dispatch({ selection: { anchor: view.state.doc.length } });

    firePaste(view, transfer([fakeImage()]));
    await settle();

    expect(errors).toEqual(['No vault is active.']);
    const text = view.state.doc.toString();
    expect(text).not.toContain('uploading:');
    expect(text).not.toContain('![](');
    expect(text).toBe('# note\n');
  });

  it('hands the link to the note it was pasted into when the view shows another by then', async () => {
    let saved: (path: string) => void = () => undefined;
    const left: string[][] = [];
    view = mount('# note\n', { save: () => new Promise((resolve) => (saved = resolve)), settleLeft: (...args) => left.push(args) });
    firePaste(view, transfer([fakeImage()]));
    await settle();
    const [placeholder] = /!\[\]\(uploading:[^)]+\)/.exec(view.state.doc.toString())!;
    view.setState(EditorState.create({ doc: '# other\n' }));
    saved('attachments/x.png');
    await settle();

    expect(view.state.doc.toString()).toBe('# other\n');
    expect(left).toEqual([[placeholder, '![](attachments/x.png)']]);
  });

  it('ignores a paste with no image and leaves the document untouched', async () => {
    let saved = false;
    view = mount('# note\n', {
      save: async () => {
        saved = true;
        return 'x';
      },
    });

    firePaste(view, transfer([]));
    await settle();

    expect(saved).toBe(false);
    expect(view.state.doc.toString()).toBe('# note\n');
  });

  it('puts the image on its own line when pasted mid-text', async () => {
    view = mount('before after\n', {
      save: async () => 'attachments/x.png',
    });
    view.dispatch({ selection: { anchor: 6 } }); // between "before" and " after"

    firePaste(view, transfer([fakeImage()]));
    await settle();

    expect(view.state.doc.toString()).toBe('before\n![](attachments/x.png)\n after\n');
  });

  it('accepts a dropped image file whose OS type is blank, by extension', async () => {
    view = mount('# note\n', { save: async () => 'attachments/x.png' });
    fireDrop(view, transfer([fakeFile('', 'logo.png')]));
    await settle();
    expect(view.state.doc.toString()).toContain('![](attachments/x.png)');
  });

  it('still ignores a dropped non-image file with a blank type', async () => {
    let saved = false;
    view = mount('# note\n', {
      save: async () => {
        saved = true;
        return 'x';
      },
    });
    fireDrop(view, transfer([fakeFile('', 'archive.zip')]));
    await settle();
    expect(saved).toBe(false);
    expect(view.state.doc.toString()).toBe('# note\n');
  });

  describe('Files-panel drag (application/x-drey-vault-path)', () => {
    it('links a vault image in place, relative to the open note, without saving', async () => {
      let saved = false;
      view = mount('# note\n', {
        save: async () => {
          saved = true;
          return 'x';
        },
        notePath: () => 'projects/foo.md',
      });
      view.dispatch({ selection: { anchor: view.state.doc.length } });

      fireDrop(view, transfer([], { 'application/x-drey-vault-path': 'assets/logo.png' }));
      await settle();

      expect(saved).toBe(false);
      expect(view.state.doc.toString()).toContain('![](../assets/logo.png)');
      expect(view.state.doc.toString()).not.toContain('uploading:');
    });

    it('uses the angle-bracket form for a path with a space', async () => {
      view = mount('# note\n', { save: async () => 'x', notePath: () => 'foo.md' });
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      fireDrop(view, transfer([], { 'application/x-drey-vault-path': 'assets/my pic.png' }));
      await settle();
      expect(view.state.doc.toString()).toContain('![](<assets/my pic.png>)');
    });

    it('links a vault note as a wikilink inline at the drop point, never its contents (req-598)', async () => {
      const targets: Array<[string, string | undefined]> = [];
      // jsdom maps the drop coordinates to position 0.
      view = mount(' see\n', {
        save: async () => 'x',
        notePath: () => 'projects/foo.md',
        noteVaultId: () => 'v1',
        noteLink: (p, id) => {
          targets.push([p, id]);
          return '[[todo]]';
        },
      });

      fireDrop(view, transfer([], { 'application/x-drey-vault-path': 'v1::notes/todo.md' }));
      await settle();

      expect(targets).toEqual([['notes/todo.md', 'v1']]);
      expect(view.state.doc.toString()).toBe('[[todo]] see\n');
      expect(view.state.selection.main.from).toBe('[[todo]]'.length);
    });

    it('falls back to the extension-less path when no wikilink name is wired', async () => {
      view = mount('', { save: async () => 'x' });
      fireDrop(view, transfer([], { 'application/x-drey-vault-path': 'notes/todo.md' }));
      await settle();
      expect(view.state.doc.toString()).toBe('[[notes/todo]]');
    });

    it('links a non-note text file as a relative Markdown link, never its contents', async () => {
      view = mount('', { save: async () => 'x', notePath: () => 'projects/foo.md' });
      fireDrop(view, transfer([], { 'application/x-drey-vault-path': 'data/big list.csv' }));
      await settle();
      expect(view.state.doc.toString()).toBe('[big list.csv](<../data/big list.csv>)');
    });

    it('links any other vault file too (a .bin used to be swallowed)', async () => {
      view = mount('', { save: async () => 'x', notePath: () => 'foo.md' });
      const event = fireDrop(view, transfer([], { 'application/x-drey-vault-path': 'data/x.bin' }));
      await settle();
      expect(event.defaultPrevented).toBe(true);
      expect(view.state.doc.toString()).toBe('[x.bin](data/x.bin)');
    });

    it('writes one link per file for a multi-selection drag, each on its own line', async () => {
      view = mount('# note\n', {
        save: async () => 'x',
        notePath: () => 'foo.md',
        noteVaultId: () => 'v1',
        noteLink: (p) => `[[${p.replace(/\.md$/, '').split('/').pop() ?? p}]]`,
      });
      fireDrop(
        view,
        transfer([], {
          'application/x-drey-vault-path': 'v1::a.md',
          'application/x-drey-vault-paths': 'v1::a.md\nv1::docs/b.md\nv1::img/c.png\nv1::d.json',
        }),
      );
      await settle();
      expect(view.state.doc.toString()).toBe(
        '[[a]]\n[[b]]\n![](img/c.png)\n[d.json](d.json)\n# note\n',
      );
    });

    it('refuses a file of another vault and writes nothing', async () => {
      const errors: string[] = [];
      view = mount('# note\n', {
        save: async () => 'x',
        noteVaultId: () => 'v1',
        crossVaultMessage: 'other vault',
        onError: (m) => errors.push(m),
      });
      const event = fireDrop(view, transfer([], { 'application/x-drey-vault-path': 'v2::notes/todo.md' }));
      await settle();
      expect(event.defaultPrevented).toBe(true);
      expect(errors).toEqual(['other vault']);
      expect(view.state.doc.toString()).toBe('# note\n');
    });
  });

  describe('pdf drop / paste', () => {
    /** A stand-in PDF; the OS often leaves the MIME blank on Explorer drags. */
    function pdfFile(type = 'application/pdf', name = 'Report.pdf'): File {
      return fakeFile(type, name);
    }

    it('stages a dropped pdf name-preserving and inserts ![name](path)', async () => {
      const calls: Array<{ fileName: string; bytes: number }> = [];
      view = mount('# note\n', {
        save: async () => 'x',
        saveNamed: async (bytes, fileName) => {
          calls.push({ fileName, bytes: bytes.length });
          return 'attachments/Report.pdf';
        },
      });
      view.dispatch({ selection: { anchor: view.state.doc.length } });

      fireDrop(view, transfer([pdfFile()]));
      await settle();

      expect(calls).toEqual([{ fileName: 'Report.pdf', bytes: 4 }]);
      const text = view.state.doc.toString();
      expect(text).toContain('![Report.pdf](attachments/Report.pdf)');
      expect(text).not.toContain('uploading:');
    });

    it('accepts a blank-MIME .pdf by extension, like images', async () => {
      let saved = '';
      view = mount('# note\n', {
        save: async () => 'x',
        saveNamed: async (_bytes, fileName) => {
          saved = fileName;
          return `attachments/${fileName}`;
        },
      });
      fireDrop(view, transfer([pdfFile('', 'quarterly.PDF')]));
      await settle();
      expect(saved).toBe('quarterly.PDF');
      expect(view.state.doc.toString()).toContain('![quarterly.PDF](attachments/quarterly.PDF)');
    });

    it('writes a path with a space so that the embed reads as one', async () => {
      view = mount('# note\n', { save: async () => 'x', saveNamed: async () => 'attachments/My Report.pdf' });
      fireDrop(view, transfer([pdfFile('application/pdf', 'My Report.pdf')]));
      await settle();
      expect(view.state.doc.toString()).toContain('![My Report.pdf](<attachments/My Report.pdf>)');
    });

    it('takes every file of a mixed drop, each as a drop of its own kind', async () => {
      view = mount('# note\n', {
        save: async () => 'attachments/x.png',
        saveNamed: async (_bytes, name) => `attachments/${name}`,
      });
      fireDrop(view, transfer([fakeImage(), pdfFile(), fakeFile('', 'plan.xlsx')]));
      await settle();
      await settle();
      const text = view.state.doc.toString();
      expect(text).toContain('![](attachments/x.png)');
      expect(text).toContain('![Report.pdf](attachments/Report.pdf)');
      expect(text).toContain('[plan.xlsx](attachments/plan.xlsx)');
    });

    it('takes every file of a mixed paste', async () => {
      view = mount('# note\n', {
        save: async () => 'attachments/x.png',
        saveNamed: async (_bytes, name) => `attachments/${name}`,
      });
      firePaste(view, transfer([fakeImage(), fakeFile('', 'plan.xlsx')]));
      await settle();
      await settle();
      const text = view.state.doc.toString();
      expect(text).toContain('![](attachments/x.png)');
      expect(text).toContain('[plan.xlsx](attachments/plan.xlsx)');
    });

    it('names a file of a mixed drop that cannot be taken', async () => {
      const errors: string[] = [];
      view = mount('# note\n', {
        save: async () => 'attachments/x.png',
        saveNamed: async (_bytes, name) => `attachments/${name}`,
        onError: (message) => errors.push(message),
      });
      fireDrop(view, transfer([fakeImage(), fakeFile('', 'README')]));
      await settle();
      expect(errors).toEqual([expect.stringContaining('README')]);
    });

    it('links a dragged vault pdf in place (alt = file name, no copy)', async () => {
      let savedNamed = false;
      view = mount('# note\n', {
        save: async () => 'x',
        saveNamed: async () => {
          savedNamed = true;
          return 'x';
        },
        notePath: () => 'projects/foo.md',
      });
      view.dispatch({ selection: { anchor: view.state.doc.length } });

      fireDrop(view, transfer([], { 'application/x-drey-vault-path': 'docs/spec v2.pdf' }));
      await settle();

      expect(savedNamed).toBe(false);
      expect(view.state.doc.toString()).toContain('![spec v2.pdf](<../docs/spec v2.pdf>)');
      expect(view.state.doc.toString()).not.toContain('uploading:');
    });

    it('pastes a pdf from the clipboard', async () => {
      let saved = '';
      view = mount('# note\n', {
        save: async () => 'x',
        saveNamed: async (_bytes, fileName) => {
          saved = fileName;
          return `attachments/${fileName}`;
        },
      });
      firePaste(view, transfer([pdfFile()]));
      await settle();
      expect(saved).toBe('Report.pdf');
      expect(view.state.doc.toString()).toContain('![Report.pdf](attachments/Report.pdf)');
    });

    it('inserts nothing when saveNamed is not configured', async () => {
      view = mount('# note\n', { save: async () => 'x' });
      const event = fireDrop(view, transfer([pdfFile()]));
      await settle();
      expect(event.defaultPrevented).toBe(true);
      expect(view.state.doc.toString()).toBe('# note\n');
    });

    it('reports a staging failure and rolls the placeholder back', async () => {
      const errors: string[] = [];
      view = mount('# note\n', {
        save: async () => 'x',
        saveNamed: () => Promise.reject(new Error('No vault is active.')),
        onError: (m) => errors.push(m),
      });
      fireDrop(view, transfer([pdfFile()]));
      await settle();
      expect(errors).toEqual(['No vault is active.']);
      expect(view.state.doc.toString()).toBe('# note\n');
    });
  });

  describe('web image drag (URL)', () => {
    it('downloads the image and adds a [Source] line under it', async () => {
      const calls: string[] = [];
      view = mount('# note\n', {
        save: async () => 'x',
        saveFromUrl: async (u) => {
          calls.push(u);
          return 'attachments/dl.png';
        },
      });
      view.dispatch({ selection: { anchor: view.state.doc.length } });

      fireDrop(view, transfer([], { 'text/uri-list': 'https://example.com/pic.png' }));
      await settle();

      expect(calls).toEqual(['https://example.com/pic.png']);
      expect(view.state.doc.toString()).toContain(
        '![](attachments/dl.png)\n[Source](<https://example.com/pic.png>)',
      );
    });

    it('extracts the URL from an <img> in text/html even without an extension', async () => {
      const calls: string[] = [];
      view = mount('# note\n', {
        save: async () => 'x',
        saveFromUrl: async (u) => {
          calls.push(u);
          return 'attachments/dl.png';
        },
      });
      fireDrop(view, transfer([], { 'text/html': '<img src="https://cdn.example.com/asset">' }));
      await settle();
      expect(calls).toEqual(['https://cdn.example.com/asset']);
    });

    it('reports a download failure and rolls the placeholder back', async () => {
      const errors: string[] = [];
      view = mount('# note\n', {
        save: async () => 'x',
        saveFromUrl: async () => {
          throw new Error('That link is not an image.');
        },
        onError: (m) => errors.push(m),
      });
      fireDrop(view, transfer([], { 'text/uri-list': 'https://example.com/pic.png' }));
      await settle();

      expect(errors).toEqual(['That link is not an image.']);
      const text = view.state.doc.toString();
      expect(text).toBe('# note\n');
    });

    it('ignores a plain hyperlink drag (no image)', async () => {
      let called = false;
      view = mount('# note\n', {
        save: async () => 'x',
        saveFromUrl: async () => {
          called = true;
          return 'x';
        },
      });
      const event = fireDrop(view, transfer([], { 'text/uri-list': 'https://example.com/article' }));
      await settle();

      expect(called).toBe(false);
      expect(event.defaultPrevented).toBe(false);
      expect(view.state.doc.toString()).toBe('# note\n');
    });

    it('does nothing with a URL drag when saveFromUrl is not configured', async () => {
      view = mount('# note\n', { save: async () => 'x' });
      const event = fireDrop(view, transfer([], { 'text/uri-list': 'https://example.com/pic.png' }));
      await settle();
      expect(event.defaultPrevented).toBe(false);
      expect(view.state.doc.toString()).toBe('# note\n');
    });
  });

  describe('OS text file drop (req-598: linked, never inlined)', () => {
    it('stages a dropped text file into attachments/ and links it', async () => {
      let read = false;
      const named: string[] = [];
      const file = {
        type: 'text/plain',
        name: 'notes.txt',
        size: 12,
        text: async () => {
          read = true;
          return 'dropped text';
        },
        arrayBuffer: async () => new Uint8Array([1, 2]).buffer,
      } as unknown as File;
      view = mount('# note\n', {
        save: async () => 'x',
        saveNamed: async (_bytes, name) => {
          named.push(name);
          return `attachments/${name}`;
        },
        notePath: () => 'foo.md',
      });
      view.dispatch({ selection: { anchor: view.state.doc.length } });

      fireDrop(view, transfer([file]));
      await settle();
      await settle();

      const text = view.state.doc.toString();
      expect(read).toBe(false);
      expect(named).toEqual(['notes.txt']);
      expect(text).toContain('[notes.txt](attachments/notes.txt)');
      expect(text).not.toContain('dropped text');
    });
  });

  describe('Office documents (ADR-0066)', () => {
    it('Alt-drop links the document where it lives and copies nothing', async () => {
      let saved = false;
      view = mount('see ', {
        save: async () => 'x',
        saveNamed: async () => {
          saved = true;
          return 'attachments/report.docx';
        },
        notePath: () => 'foo.md',
        pathForFile: () => 'C:\\Docs\\My report (v2).docx',
      });
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      const event = fireDrop(view, transfer([fakeFile('', 'My report (v2).docx')]), true);
      await settle();
      expect(event.defaultPrevented).toBe(true);
      expect(saved).toBe(false);
      expect(view.state.doc.toString()).toContain(
        '[My report (v2).docx](file:///C:/Docs/My%20report%20%28v2%29.docx)',
      );
    });

    it('Alt-drop of a non-document file falls back to the normal staging', async () => {
      let savedName = '';
      view = mount('# note\n', {
        save: async () => 'x',
        saveNamed: async (_bytes, fileName) => {
          savedName = fileName;
          return 'attachments/tool.zip';
        },
        notePath: () => 'foo.md',
        pathForFile: () => 'C:\\Docs\\tool.zip',
      });
      fireDrop(view, transfer([fakeFile('', 'tool.zip')]), true);
      await settle();
      expect(savedName).toBe('tool.zip');
      expect(view.state.doc.toString()).toContain('[tool.zip](attachments/tool.zip)');
    });

    it('Alt-drop without a local path stages the document as usual', async () => {
      view = mount('# note\n', {
        save: async () => 'x',
        saveNamed: async () => 'attachments/report.docx',
        notePath: () => 'foo.md',
        pathForFile: () => '',
      });
      fireDrop(view, transfer([fakeFile('', 'report.docx')]), true);
      await settle();
      expect(view.state.doc.toString()).toContain('[report.docx](attachments/report.docx)');
    });

    it('links a vault document dragged from the Files panel in place', async () => {
      let saved = false;
      view = mount('see ', {
        save: async () => {
          saved = true;
          return 'x';
        },
        notePath: () => 'projects/foo.md',
      });
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      fireDrop(view, transfer([], { 'application/x-drey-vault-path': 'v1::docs/Plan 2026.xlsx' }));
      await settle();
      expect(saved).toBe(false);
      expect(view.state.doc.toString()).toContain('[Plan 2026.xlsx](<../docs/Plan 2026.xlsx>)');
    });
  });

  describe('generic OS file staging (milestone 31)', () => {
    it('stages a leftover file name-preserving and inserts a Markdown link', async () => {
      let savedName = '';
      view = mount('# note\n', {
        save: async () => 'attachments/x.png',
        saveNamed: async (_bytes, fileName) => {
          savedName = fileName;
          return 'attachments/report.docx';
        },
        notePath: () => 'foo.md',
      });
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      fireDrop(view, transfer([fakeFile('', 'report.docx')]));
      await settle();
      expect(savedName).toBe('report.docx');
      const text = view.state.doc.toString();
      expect(text).toContain('[report.docx](attachments/report.docx)');
      expect(text).not.toContain('uploading:');
    });

    it('refuses a leftover file over the size cap with a notice', async () => {
      const errors: string[] = [];
      view = mount('# note\n', {
        save: async () => 'attachments/x.png',
        saveNamed: async () => 'attachments/big.bin',
        onError: (message) => errors.push(message),
      });
      const big = { ...fakeFile('', 'big.bin'), size: 101 * 1024 * 1024 } as unknown as File;
      fireDrop(view, transfer([big]));
      await settle();
      expect(errors[0]).toContain('too large to attach');
      expect(view.state.doc.toString()).toBe('# note\n');
    });

    it('skips an extension-less leftover with a notice, saving nothing', async () => {
      const errors: string[] = [];
      let saved = false;
      view = mount('# note\n', {
        save: async () => 'attachments/x.png',
        saveNamed: async () => {
          saved = true;
          return 'attachments/x';
        },
        onError: (message) => errors.push(message),
      });
      fireDrop(view, transfer([fakeFile('', 'artifact')]));
      await settle();
      expect(saved).toBe(false);
      expect(errors[0]).toContain('artifact');
      expect(view.state.doc.toString()).toBe('# note\n');
    });
  });

  describe('the link to a stored file', () => {
    /** The note's text after dropping `file` into the note at `notePath`; the store answers as `VaultManager.saveAsset` does. */
    async function dropped(file: File, notePath: string, paste = false): Promise<string> {
      view = mount('', { save: async () => 'attachments/x.png', saveNamed: async (_bytes, name) => `attachments/${name}`, notePath: () => notePath });
      (paste ? firePaste : fireDrop)(view, transfer([file]));
      await settle();
      return view.state.doc.toString().trim();
    }

    it('starts at the note, also for a note in a folder', async () => {
      expect(await dropped(fakeFile('', 'plan.xlsx'), 'design/Winter mode.md')).toBe('[plan.xlsx](attachments/plan.xlsx)');
      expect(await dropped(fakeFile('', 'plan.pdf'), 'design/Winter mode.md')).toBe('![plan.pdf](attachments/plan.pdf)');
      expect(await dropped(fakeImage(), 'design/Winter mode.md')).toBe('![](attachments/x.png)');
    });

    it.each([false, true])('shows a PDF whose name has a space or a parenthesis (paste: %s)', async (paste) => {
      expect(await dropped(fakeFile('', 'Plan (v2).pdf'), 'a.md', paste)).toBe('![Plan (v2).pdf](<attachments/Plan (v2).pdf>)');
    });

    it('does not end at a # or a % of the name', async () => {
      const text = await dropped(fakeFile('', 'C# 100% [final].xlsx'), 'design/a.md');
      expect(text).toBe('[C# 100% \\[final\\].xlsx](<attachments/C%23 100%25 [final].xlsx>)');
      const target = /\(<(.*)>\)$/.exec(text)![1]!;
      expect(resolveVaultLink('design/a.md', target, (path) => path)).toBe('design/attachments/C# 100% [final].xlsx');
      expect(await dropped(fakeFile('', 'A#1.pdf'), 'a.md')).toBe('![A#1.pdf](attachments/A%231.pdf)');
    });
  });
});
