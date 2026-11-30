import { cookies } from 'next/headers';
import { AppShell } from '@/components/shell/app-shell';
import { SIDEBAR_COOKIE } from '@/components/shell/constants';
import { agentApi } from '@/server/agent-api/runtime';
import { pageSession } from '@/server/ui/page-session';
import { logoutAction, resetDemoAction } from './actions';

/** Area del gestionale: serve una sessione demo valida (altrimenti si torna all'accesso). */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await pageSession();
  const collapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === 'collapsed';
  const open = await agentApi().listOpenConfirmations(ctx);
  return (
    <AppShell
      initialCollapsed={collapsed}
      counts={{ openConfirmations: open.length }}
      role={ctx.role}
      onReset={resetDemoAction}
      onLogout={logoutAction}
    >
      {children}
    </AppShell>
  );
}
