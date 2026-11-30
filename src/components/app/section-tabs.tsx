'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

/** Schede di una sezione (stile della scheda: sottolineatura da 2 px sulla scheda attiva, il resto in grigio). */
export function SectionTabs({
  tabs,
  label,
}: {
  label: string;
  tabs: Array<{ href: string; label: string; exact?: boolean }>;
}) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="-mb-px overflow-x-auto">
      <ul className="flex gap-6 border-b">
        {tabs.map((t) => {
          const active = t.exact
            ? pathname === t.href ||
              (pathname.startsWith(`${t.href}/`) &&
                !tabs.some((o) => o !== t && pathname.startsWith(o.href) && o.href.length > t.href.length))
            : pathname === t.href || pathname.startsWith(`${t.href}/`);
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  '-mb-px block border-b-2 pb-2 text-[14px] whitespace-nowrap transition-colors',
                  active
                    ? 'border-foreground font-medium text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
