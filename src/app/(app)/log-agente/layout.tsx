import { Page } from '@/components/app/primitives';
import { SectionTabs } from '@/components/app/section-tabs';
import { pageSession } from '@/server/ui/page-session';

/**
 * LOG E MONITORAGGIO (FASE 10, requisiti H4, U14): una sezione con schede.
 * Esecuzioni e chiamate MCP sono quelle della sessione; l'audit è visibile solo all'amministratore.
 */
export default async function LogLayout({ children }: { children: React.ReactNode }) {
  const ctx = await pageSession();
  const tabs = [
    { href: '/log-agente', label: 'Esecuzioni', exact: true },
    { href: '/log-agente/mcp', label: 'Chiamate MCP' },
    { href: '/log-agente/consumi', label: 'Consumi AI' },
    { href: '/log-agente/stato', label: 'Stato del sistema' },
    ...(ctx.role === 'admin' ? [{ href: '/log-agente/audit', label: 'Audit' }] : []),
  ];
  return (
    <Page>
      <h1 className="text-[22px] leading-7 font-semibold tracking-[-0.01em]">Log dell&apos;agente</h1>
      <SectionTabs label="Sezioni del log" tabs={tabs} />
      {children}
    </Page>
  );
}
