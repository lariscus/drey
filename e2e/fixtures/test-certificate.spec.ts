import { X509Certificate } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { testCertificate } from './test-certificate';

describe('testCertificate', () => {
  it('is valid now, for the one name, and signed by its own key', () => {
    const { cert } = testCertificate('ferries.example');
    const read = new X509Certificate(cert);
    expect(read.checkHost('ferries.example')).toBe('ferries.example');
    expect(read.checkHost('other.example')).toBeUndefined();
    expect(read.verify(read.publicKey)).toBe(true);
    expect(Date.parse(read.validFrom)).toBeLessThan(Date.now());
    expect(Date.parse(read.validTo)).toBeGreaterThan(Date.now());
  });
});
