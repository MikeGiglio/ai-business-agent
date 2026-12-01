import type { NextConfig } from 'next';

/**
 * Configurazione Next.js.
 * - Header di sicurezza su tutte le risposte (vedi docs/01-architettura/sicurezza.md §5).
 * - `poweredByHeader: false` per non rivelare il framework.
 */
const isDev = process.env.NODE_ENV === 'development';

/**
 * Content-Security-Policy "senza nonce" (guida Next.js, FASE 14): le pagine restano statiche.
 * - `'unsafe-inline'` negli script serve agli script di avvio di Next.js; `'unsafe-eval'` solo in sviluppo (React).
 * - `'unsafe-inline'` negli stili serve a Mermaid, che disegna gli SVG con elementi <style>.
 * - `connect-src 'self'`: il browser parla solo con questo sito (SSE dell'assistente compreso).
 * - `upgrade-insecure-requests` solo su Vercel: in locale l'app gira in http.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(process.env.VERCEL ? ['upgrade-insecure-requests'] : []),
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Le pagine Documentazione, Architettura e Test Center leggono i file di docs/ dal disco del server:
  // vanno inclusi esplicitamente nel pacchetto della funzione (Vercel).
  outputFileTracingIncludes: {
    '/documentazione': ['./docs/**/*.md'],
    '/architettura': ['./docs/diagrams/**/*'],
    '/test-center': ['./docs/01-architettura/scenari-test.md'],
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
