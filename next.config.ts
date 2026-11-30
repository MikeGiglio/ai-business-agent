import type { NextConfig } from 'next';

/**
 * Configurazione Next.js.
 * - Header di sicurezza su tutte le risposte (vedi docs/01-architettura/sicurezza.md §5).
 * - `poweredByHeader: false` per non rivelare il framework.
 */
const securityHeaders = [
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
