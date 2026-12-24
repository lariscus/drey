import { normalizeAddress } from './normalize-address';

describe('normalizeAddress (browser plugin)', () => {
  it('passes through an existing http(s) URL', () => {
    expect(normalizeAddress('https://x.dev')).toBe('https://x.dev');
    expect(normalizeAddress('http://example.com/a?b=1')).toBe('http://example.com/a?b=1');
    expect(normalizeAddress('  https://x.dev  ')).toBe('https://x.dev');
  });

  it('passes through about: URLs', () => {
    expect(normalizeAddress('about:blank')).toBe('about:blank');
  });

  it('https-prefixes a bare host', () => {
    expect(normalizeAddress('example.com')).toBe('https://example.com');
    expect(normalizeAddress('sub.example.co.uk/p?q=1')).toBe('https://sub.example.co.uk/p?q=1');
  });

  it.each(['localhost', 'localhost:3000', 'LOCALHOST:3000/a?b=1', 'app.localhost:4200', '127.0.0.1', '127.0.0.1:8080/x', '[::1]', '[::1]:3000/x'])(
    'http-prefixes %s, an address of this computer',
    (address) => {
      expect(normalizeAddress(address)).toBe(`http://${address}`);
      expect(normalizeAddress(`//${address}`)).toBe(`http://${address}`);
      expect(normalizeAddress(`https://${address}`)).toBe(`https://${address}`);
    },
  );

  it('https-prefixes a host that only looks local, and any other IPv4', () => {
    expect(normalizeAddress('localhost.example.com')).toBe('https://localhost.example.com');
    expect(normalizeAddress('192.168.1.5:8080/x')).toBe('https://192.168.1.5:8080/x');
  });

  it('upgrades a protocol-relative URL', () => {
    expect(normalizeAddress('//example.com/a')).toBe('https://example.com/a');
  });

  it('searches for free text', () => {
    expect(normalizeAddress('hello world')).toBe('https://duckduckgo.com/?q=hello%20world');
    expect(normalizeAddress('what is rust')).toBe('https://duckduckgo.com/?q=what%20is%20rust');
    // A single bare word is not a host (no dot) -> search.
    expect(normalizeAddress('test')).toBe('https://duckduckgo.com/?q=test');
  });

  it('never navigates to a non-http scheme -- searches instead', () => {
    expect(normalizeAddress('file:///c:/x')).toBe('https://duckduckgo.com/?q=file%3A%2F%2F%2Fc%3A%2Fx');
    expect(normalizeAddress('javascript:alert(1)')).toBe(
      'https://duckduckgo.com/?q=javascript%3Aalert(1)',
    );
  });

  it('returns empty for empty input', () => {
    expect(normalizeAddress('')).toBe('');
    expect(normalizeAddress('   ')).toBe('');
  });
});
