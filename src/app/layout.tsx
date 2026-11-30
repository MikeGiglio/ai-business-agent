import type { Metadata } from 'next';
import './globals.css';
import { Geist } from 'next/font/google';
import { cn } from '@/lib/utils';

const geist = Geist({ subsets: ['latin'], variable: '--font-sans' });

export const metadata: Metadata = {
  title: { default: 'AI Business Agent · NovaDesk', template: '%s · AI Business Agent' },
  description:
    'Project Work 26 (L-31): gestionale della NovaDesk S.r.l. (impresa fittizia) con server MCP e harness agentico.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="it" suppressHydrationWarning className={cn('font-sans', geist.variable)}>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
