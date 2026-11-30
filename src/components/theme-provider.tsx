'use client';

import { ThemeProvider as NextThemesProvider } from 'next-themes';

/** Tema chiaro/scuro: classe `.dark` su <html>, preferenza salvata nel browser, di default quella del sistema. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      {children}
    </NextThemesProvider>
  );
}
