import { describe, expect, it } from 'vitest';
import { SERVICE_ENV, serviceOff } from './service-env';

describe('DREY_SERVICE', () => {
  it('is off only when it says off', () => {
    expect(serviceOff({ [SERVICE_ENV]: 'off' })).toBe(true);
    expect(serviceOff({ [SERVICE_ENV]: ' OFF ' })).toBe(true);
    expect(serviceOff({})).toBe(false);
    expect(serviceOff({ [SERVICE_ENV]: 'on' })).toBe(false);
    expect(serviceOff({ [SERVICE_ENV]: '' })).toBe(false);
  });
});
