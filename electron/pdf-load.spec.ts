import { loadForPrint, PrintPage } from './pdf-load';

function page(load: () => Promise<void>): PrintPage & { stopped: number; scripts: string[] } {
  const fake = {
    stopped: 0,
    scripts: [] as string[],
    loadFile: () => load(),
    webContents: {
      stop: () => void fake.stopped++,
      executeJavaScript: (code: string) => {
        fake.scripts.push(code);
        return Promise.resolve();
      },
    },
  };
  return fake;
}

describe('loadForPrint', () => {
  it('stops a load that hangs on a web picture and goes on to print', async () => {
    const hung = page(() => new Promise<void>(() => undefined));
    await loadForPrint(hung, 'x.html', 5);
    expect(hung.stopped).toBe(1);
    expect(hung.scripts).toHaveLength(1);
  });

  it('does not stop a page that loaded', async () => {
    const fine = page(() => Promise.resolve());
    await loadForPrint(fine, 'x.html', 1000);
    expect(fine.stopped).toBe(0);
    expect(fine.scripts).toHaveLength(1);
  });

  it('passes on a load that failed', async () => {
    const failed = page(() => Promise.reject(new Error('ERR_FILE_NOT_FOUND')));
    await expect(loadForPrint(failed, 'x.html', 1000)).rejects.toThrow('ERR_FILE_NOT_FOUND');
  });
});
