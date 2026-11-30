'use client';

import { CircleUser, Menu, PanelLeftClose, PanelLeftOpen, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useTransition } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { BrandMark } from './brand-mark';
import { NAV_FOOTER, NAV_GROUPS, titleFor, type NavItem } from './nav-config';
import { ThemeToggle } from './theme-toggle';

import { SIDEBAR_COOKIE } from './constants';

export { SIDEBAR_COOKIE };

export interface ShellProps {
  children: React.ReactNode;
  initialCollapsed: boolean;
  counts: { openConfirmations: number };
  role: 'admin' | 'operator';
  onReset: () => Promise<void>;
  onLogout: () => Promise<void>;
}

/**
 * Guscio dell'applicazione, stile "framed sheet":
 * - cornice tenue (barra laterale + barra in alto da 48 px) senza linee tra le due;
 * - il lavoro su un foglio bianco staccato di 8 px dai bordi destro e inferiore, angoli da 16 px, bordo sottile, nessuna ombra;
 * - su telefono la cornice sparisce: il foglio diventa lo schermo e la navigazione si apre in un pannello.
 */
export function AppShell({ children, initialCollapsed, counts, role, onReset, onLogout }: ShellProps) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${SIDEBAR_COOKIE}=${next ? 'collapsed' : 'open'}; path=/; max-age=31536000; samesite=lax`;
  };

  return (
    <div className="flex h-dvh bg-frame">
      <a
        href="#contenuto"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2"
      >
        Vai al contenuto
      </a>

      {/* Barra laterale (desktop e tablet) */}
      <aside
        aria-label="Navigazione principale"
        className={cn(
          'hidden shrink-0 flex-col transition-[width] duration-200 md:flex',
          collapsed ? 'w-14' : 'w-[228px]',
        )}
      >
        <div className={cn('flex h-12 items-center gap-2.5', collapsed ? 'justify-center' : 'px-4')}>
          <BrandMark size={24} />
          {!collapsed && (
            <div className="min-w-0 leading-tight">
              <p className="truncate text-[14px] font-semibold">NovaDesk</p>
              <p className="truncate text-[12px] text-muted-foreground">Sessione demo</p>
            </div>
          )}
        </div>
        <SidebarNav collapsed={collapsed} pathname={pathname} counts={counts} />
        <div className={cn('mt-auto flex flex-col gap-0.5 pb-3', collapsed ? 'px-2' : 'px-3')}>
          {NAV_FOOTER.map((item) => (
            <NavLink key={item.href} item={item} collapsed={collapsed} pathname={pathname} counts={counts} />
          ))}
          <Button
            variant="ghost"
            onClick={toggle}
            aria-label={collapsed ? 'Espandi la barra laterale' : 'Comprimi la barra laterale'}
            className={cn('h-8 text-muted-foreground', collapsed ? 'justify-center px-0' : 'justify-start px-2.5')}
          >
            {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
            {!collapsed && <span className="font-normal">Comprimi</span>}
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Barra in alto: sullo stesso fondo della cornice, nessuna linea */}
        <header className="flex h-12 shrink-0 items-center gap-2 px-3 md:pr-4 md:pl-1">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="size-8 md:hidden" aria-label="Apri il menu">
                <Menu className="size-4" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-[280px] bg-frame p-0">
              <SheetHeader className="flex-row items-center gap-2.5 px-4 py-3">
                <BrandMark size={24} />
                <SheetTitle className="text-[14px]">NovaDesk</SheetTitle>
              </SheetHeader>
              <div onClick={() => setMobileOpen(false)} className="flex flex-col pb-4">
                <SidebarNav collapsed={false} pathname={pathname} counts={counts} />
                <div className="px-3">
                  {NAV_FOOTER.map((item) => (
                    <NavLink key={item.href} item={item} collapsed={false} pathname={pathname} counts={counts} />
                  ))}
                </div>
              </div>
            </SheetContent>
          </Sheet>
          <p className="truncate font-medium md:hidden">{titleFor(pathname)}</p>

          <form
            action="/assistente"
            method="get"
            role="search"
            className="mx-auto hidden w-full max-w-[548px] md:block"
          >
            <label htmlFor="chiedi-agente" className="sr-only">
              Chiedi all&apos;assistente
            </label>
            <div className="relative">
              <Sparkles className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                id="chiedi-agente"
                name="domanda"
                maxLength={2000}
                placeholder="Chiedi all'assistente, es. «Quali prodotti sono sotto il punto di riordino?»"
                className="h-8 w-full rounded-md border border-input bg-background pr-3 pl-8 text-[14px] placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              />
            </div>
          </form>

          <div className="ml-auto flex items-center gap-1 md:ml-0">
            <ThemeToggle />
            <AccountMenu role={role} onReset={onReset} onLogout={onLogout} />
          </div>
        </header>

        <main
          id="contenuto"
          tabIndex={-1}
          className="min-h-0 flex-1 overflow-y-auto bg-background outline-none md:mr-2 md:mb-2 md:rounded-2xl md:border"
        >
          {children}
        </main>
      </div>
    </div>
  );
}

function SidebarNav({
  collapsed,
  pathname,
  counts,
}: {
  collapsed: boolean;
  pathname: string;
  counts: ShellProps['counts'];
}) {
  return (
    <nav className={cn('flex flex-col gap-5 pt-3', collapsed ? 'px-2' : 'px-3')}>
      {NAV_GROUPS.map((group) => (
        <div key={group.label} className="flex flex-col gap-0.5">
          {collapsed ? (
            <span className="sr-only">{group.label}</span>
          ) : (
            <p className="px-2.5 pb-1 text-[12px] text-muted-foreground">{group.label}</p>
          )}
          {group.items.map((item) => (
            <NavLink key={item.href} item={item} collapsed={collapsed} pathname={pathname} counts={counts} />
          ))}
        </div>
      ))}
    </nav>
  );
}

function NavLink({
  item,
  collapsed,
  pathname,
  counts,
}: {
  item: NavItem;
  collapsed: boolean;
  pathname: string;
  counts: ShellProps['counts'];
}) {
  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
  const count = item.countKey ? counts[item.countKey] : 0;
  const Icon = item.icon;
  const link = (
    <Link
      href={item.href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex h-8 items-center gap-2.5 rounded-md text-[14px] transition-colors',
        collapsed ? 'relative justify-center' : 'px-2.5',
        active
          ? 'bg-sidebar-accent text-foreground'
          : 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground',
      )}
    >
      <Icon className="size-4 shrink-0" strokeWidth={1.75} />
      {collapsed ? (
        <span className="sr-only">
          {item.label}
          {count > 0 ? `, ${count} in attesa` : ''}
        </span>
      ) : (
        <span className="truncate">{item.label}</span>
      )}
      {count > 0 &&
        (collapsed ? (
          <span aria-hidden="true" className="absolute top-1 right-1 size-2 rounded-full bg-negative" />
        ) : (
          <span className="num ml-auto rounded-full bg-negative px-1.5 text-[11px] leading-[18px] font-medium text-white">
            <span className="sr-only">Conferme in attesa: </span>
            {count}
          </span>
        ))}
    </Link>
  );
  if (!collapsed) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  );
}

function AccountMenu({ role, onReset, onLogout }: Pick<ShellProps, 'role' | 'onReset' | 'onLogout'>) {
  const [confirmReset, setConfirmReset] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label="Account e sessione">
            <CircleUser className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="font-normal">
            <p className="font-medium">{role === 'admin' ? 'Amministratore' : 'Operatore demo'}</p>
            <p className="text-[12px] text-muted-foreground">Dati sintetici, isolati in questa sessione</p>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setConfirmReset(true)}>Ripristina i dati della demo…</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => start(() => onLogout())}>Esci</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Ripristinare i dati della demo?</AlertDialogTitle>
            <AlertDialogDescription>
              Ordini e giacenze di questa sessione tornano allo stato iniziale e le conferme ancora aperte vengono
              annullate. Conversazioni, log dell&apos;agente e storico dei consumi restano. Le altre sessioni non
              vengono toccate.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction disabled={pending} onClick={() => start(() => onReset())}>
              Ripristina
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
