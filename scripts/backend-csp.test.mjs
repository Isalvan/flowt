import { describe, expect, it } from 'vitest';
import { backendConnectSources, firebaseJsonWithBackend, withConnectSources } from './backend-csp.mjs';

describe('backend CSP', () => {
  it('adds nothing without backend variables', () => {
    expect(backendConnectSources({})).toEqual([]);
    expect(withConnectSources("default-src 'self'; connect-src 'self'", [])).toBe("default-src 'self'; connect-src 'self'");
  });

  it('allows the API origin and the Reverb websocket', () => {
    const sources = backendConnectSources({ VITE_API_BASE_URL: 'https://api.aether.test/', VITE_REVERB_HOST: 'ws.aether.test', VITE_REVERB_SCHEME: 'https', VITE_REVERB_PORT: '443' });
    expect(sources).toEqual(['https://api.aether.test', 'wss://ws.aether.test']);
    expect(withConnectSources("default-src 'self'; connect-src 'self' https://x.test; img-src 'self'", sources))
      .toBe("default-src 'self'; connect-src 'self' https://x.test https://api.aether.test wss://ws.aether.test; img-src 'self'");
  });

  it('allows Sentry only when the build reports errors', () => {
    expect(backendConnectSources({ VITE_SENTRY_DSN: 'https://abc@o1.ingest.de.sentry.io/2' })).toEqual(['https://o1.ingest.de.sentry.io']);
  });

  it('keeps a non default Reverb port and rejects malformed values', () => {
    expect(backendConnectSources({ VITE_REVERB_HOST: 'api.test', VITE_REVERB_SCHEME: 'http', VITE_REVERB_PORT: '6001' })).toEqual(['ws://api.test:6001']);
    expect(() => backendConnectSources({ VITE_API_BASE_URL: 'api.test' })).toThrow();
    expect(() => backendConnectSources({ AETHER_CSP_CONNECT_SRC: 'javascript:alert(1)' })).toThrow();
  });

  it('patches the Hosting header in firebase.json', () => {
    const text = JSON.stringify({ hosting: { headers: [{ source: '**', headers: [{ key: 'Content-Security-Policy', value: "connect-src 'self'" }, { key: 'X-Frame-Options', value: 'DENY' }] }] } });
    const patched = JSON.parse(firebaseJsonWithBackend(text, ['https://api.test']));
    expect(patched.hosting.headers[0].headers[0].value).toBe("connect-src 'self' https://api.test");
    expect(patched.hosting.headers[0].headers[1].value).toBe('DENY');
  });
});
