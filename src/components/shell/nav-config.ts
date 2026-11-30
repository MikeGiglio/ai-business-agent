import {
  BookOpen,
  FlaskConical,
  Gauge,
  MessagesSquare,
  Network,
  Package,
  ReceiptText,
  ScrollText,
  Settings,
  Users,
  Warehouse,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Chiave per un contatore (solo code che richiedono un'azione). */
  countKey?: 'openConfirmations';
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/** Sezioni del gestionale (requisiti U07–U18). Le voci sono altre pagine, mai ancore della pagina corrente. */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Gestionale',
    items: [
      { href: '/panoramica', label: 'Panoramica', icon: Gauge },
      { href: '/ordini', label: 'Ordini', icon: ReceiptText },
      { href: '/prodotti', label: 'Prodotti', icon: Package },
      { href: '/magazzino', label: 'Magazzino', icon: Warehouse },
      { href: '/clienti', label: 'Clienti', icon: Users },
    ],
  },
  {
    label: 'Agente',
    items: [
      { href: '/assistente', label: 'Assistente AI', icon: MessagesSquare, countKey: 'openConfirmations' },
      { href: '/log-agente', label: "Log dell'agente", icon: ScrollText },
      { href: '/strumenti-mcp', label: 'Strumenti MCP', icon: Wrench },
      { href: '/test-center', label: 'Test Center', icon: FlaskConical },
    ],
  },
  {
    label: 'Progetto',
    items: [
      { href: '/architettura', label: 'Architettura', icon: Network },
      { href: '/documentazione', label: 'Documentazione', icon: BookOpen },
    ],
  },
];

export const NAV_FOOTER: NavItem[] = [{ href: '/impostazioni', label: 'Impostazioni', icon: Settings }];

export function titleFor(pathname: string): string {
  for (const item of [...NAV_GROUPS.flatMap((g) => g.items), ...NAV_FOOTER]) {
    if (pathname === item.href || pathname.startsWith(`${item.href}/`)) return item.label;
  }
  return 'NovaDesk';
}
