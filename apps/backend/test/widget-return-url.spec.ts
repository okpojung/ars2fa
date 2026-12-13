import { normalizeOrigin, normalizeReturnUrl, parseOrigins } from '../src/modules/ars-engine/widget.service';

describe('widget return_url (phone goes back to the customer page after a verified call)', () => {
  const origin = normalizeOrigin('https://pro-dev.example.org')!;
  test('absent stays absent; a same-origin https page is kept as is', () => {
    expect(normalizeReturnUrl(undefined, origin)).toBeUndefined();
    expect(normalizeReturnUrl('https://pro-dev.example.org/auth/qr/approve#done=pc', origin)).toBe('https://pro-dev.example.org/auth/qr/approve#done=pc');
    expect(normalizeReturnUrl(' https://PRO-DEV.example.org/x?y=1 ', origin)).toBe('https://pro-dev.example.org/x?y=1');
  });
  test('anything that is not https on exactly the widget origin is refused (null)', () => {
    for (const bad of ['', 'http://pro-dev.example.org/a', 'https://evil.example.org/a', 'https://pro-dev.example.org.evil.org/a',
      'https://user:pw@pro-dev.example.org/a', 'javascript:alert(1)', '/relative', 'https://pro-dev.example.org:8443/a', 'x'.repeat(501)]) {
      expect(normalizeReturnUrl(bad, origin)).toBeNull();
    }
  });
  test('parseOrigins still normalizes the registered list', () => {
    expect(parseOrigins('https://A.example.org, http://localhost:5173')).toEqual(['https://a.example.org', 'http://localhost:5173']);
  });
});