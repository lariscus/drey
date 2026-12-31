import { HandOverService } from './hand-over.service';

describe('HandOverService', () => {
  it('opens through the first plugin that can, and through none once it is gone', () => {
    const service = new HandOverService();
    const open = vi.fn();
    service.register();
    const off = service.register({ open });
    service.open('T-1');
    off();
    service.open('T-2');
    expect(open.mock.calls).toEqual([['T-1']]);
  });
});
