import type { Metadata } from 'next';
import { Pill } from '@/components/app/primitives';
import { AgentPrefsForm, GlobalSettingsForm, ResetDemoButton } from '@/components/app/settings-forms';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { serverEnv } from '@/config/env';
import { formatUsd } from '@/lib/format';
import { agentApi } from '@/server/agent-api/runtime';
import { getDb } from '@/server/db/client';
import { SettingsService } from '@/server/services/settings-service';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Impostazioni' };

const SCOPE: Record<string, string> = {
  session: 'Questa sessione',
  access_code: 'Codice demo (tutte le sue sessioni)',
  global: 'Intera applicazione, questo mese',
};

/** Sezione a due colonne (scheda dello stile): titolo e descrizione a sinistra, pannello a destra. */
function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-4 border-b py-8 first:pt-0 last:border-0 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)] lg:gap-12">
      <div className="lg:pt-1.5">
        <h2 className="text-[16px] font-medium">{title}</h2>
        <div className="mt-1 text-[14px] text-muted-foreground">{description}</div>
      </div>
      <div className="min-w-0 rounded-2xl bg-raised p-4">{children}</div>
    </section>
  );
}

/** IMPOSTAZIONI (requisito U18) — preferenze dell'operatore, budget, dati della demo; impostazioni globali solo admin. */
export default async function SettingsPage() {
  const ctx = await pageSession();
  const api = agentApi();
  const [models, budget, settings] = await Promise.all([
    api.listModels(),
    api.budgetStatus(ctx),
    new SettingsService(getDb()).getAll(),
  ]);
  const visible = models.models.filter((m) => m.provider !== 'mock');
  const isAdmin = ctx.role === 'admin';

  return (
    <div className="mx-auto w-full max-w-[1152px] p-4 md:p-6">
      <h1 className="mb-8 text-[22px] leading-7 font-semibold tracking-[-0.01em]">Impostazioni</h1>

      <Section
        title="Assistente"
        description="Il modello usato quando apri l'assistente e quante iterazioni può fare per ogni richiesta. Restano in questo browser; il server applica comunque i limiti globali."
      >
        <AgentPrefsForm
          maxIterationsGlobal={settings.agentLimits.maxIterationsDefault}
          models={visible.map((m) => ({
            key: `${m.provider}/${m.modelId}`,
            label: m.displayName,
            usable: m.enabled && m.configured,
            isDefault: m.isDefault,
          }))}
        />
      </Section>

      <Section
        title="Modelli disponibili"
        description="Il catalogo dei modelli è nel database (ai_models): ID, prezzi e opzioni si aggiornano senza toccare il codice. Le chiavi dei fornitori restano sul server."
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-0">Modello</TableHead>
              <TableHead>Stato</TableHead>
              <TableHead className="text-right">Prezzo per milione di token</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((m) => {
              const p = m.pricing as { input?: number; output?: number; free?: boolean };
              return (
                <TableRow key={`${m.provider}/${m.modelId}`}>
                  <TableCell className="pl-0">
                    {m.displayName}
                    <span className="block font-mono text-[12px] text-muted-foreground">{m.modelId}</span>
                  </TableCell>
                  <TableCell>
                    {!m.enabled ? (
                      <Pill>Disattivato</Pill>
                    ) : !m.configured ? (
                      <Pill tone="warning">Chiave mancante</Pill>
                    ) : (
                      <Pill>{m.availability === 'available' ? 'Disponibile' : 'Configurato'}</Pill>
                    )}
                  </TableCell>
                  <TableCell className="num text-right text-muted-foreground">
                    {p.free || (p.input === 0 && p.output === 0)
                      ? 'gratuito'
                      : `${formatUsd(p.input ?? 0)} in · ${formatUsd(p.output ?? 0)} out`}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Section>

      <Section
        title="Budget AI"
        description={`Prima di ogni chiamata al modello il costo massimo viene prenotato su tutti i livelli; se uno non ha capienza, il modello non viene chiamato. Limite per singola richiesta: ${formatUsd(budget.runLimitUsd)}.`}
      >
        <ul className="flex flex-col gap-4">
          {budget.scopes.map((s) => {
            const used = s.spentUsd + s.reservedUsd;
            const pct = s.limitUsd > 0 ? Math.min(100, (used / s.limitUsd) * 100) : 0;
            return (
              <li key={s.scope}>
                <div className="flex items-baseline justify-between gap-3">
                  <p>{SCOPE[s.scope] ?? s.scope}</p>
                  <p className="num text-muted-foreground">
                    <span className="text-foreground">{formatUsd(used)}</span> di {formatUsd(s.limitUsd)}
                  </p>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-background" aria-hidden="true">
                  <div
                    className={pct >= 90 ? 'h-full bg-negative' : 'h-full bg-chart-1'}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                {s.reservedUsd > 0 && (
                  <p className="num mt-1 text-[12px] text-muted-foreground">
                    di cui prenotati ora: {formatUsd(s.reservedUsd)}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </Section>

      <Section
        title="Dati della demo"
        description="Riporta ordini e giacenze di questa sessione allo stato iniziale, per ripetere una prova da capo."
      >
        <ResetDemoButton />
      </Section>

      <Section
        title="Impostazioni globali"
        description={
          isAdmin
            ? 'Valgono per tutte le sessioni. Ogni modifica è registrata nell’audit.'
            : 'Valgono per tutte le sessioni e può cambiarle solo l’amministratore. Qui le vedi in sola lettura.'
        }
      >
        {isAdmin ? (
          <GlobalSettingsForm
            values={{
              aiEnabled: settings.aiEnabled,
              providers: settings.enabledProviders,
              globalMonthlyUsd: settings.budgetLimits.globalMonthlyUsd,
              accessCodeMonthlyUsd: settings.budgetLimits.accessCodeMonthlyUsd,
              sessionUsd: settings.budgetLimits.sessionUsd,
              runUsd: settings.budgetLimits.runUsd,
              maxIterationsDefault: settings.agentLimits.maxIterationsDefault,
              budgetCap: serverEnv().AI_MONTHLY_BUDGET_USD,
            }}
          />
        ) : (
          <dl className="num grid grid-cols-[1fr_auto] gap-x-6 gap-y-2">
            <dt className="text-muted-foreground">Assistente AI</dt>
            <dd className="text-right">{settings.aiEnabled ? 'Attivo' : 'Disattivato'}</dd>
            <dt className="text-muted-foreground">Fornitori abilitati</dt>
            <dd className="text-right">{settings.enabledProviders.join(', ') || '—'}</dd>
            <dt className="text-muted-foreground">Budget globale mensile</dt>
            <dd className="text-right">{formatUsd(settings.budgetLimits.globalMonthlyUsd)}</dd>
            <dt className="text-muted-foreground">Per codice demo</dt>
            <dd className="text-right">{formatUsd(settings.budgetLimits.accessCodeMonthlyUsd)}</dd>
            <dt className="text-muted-foreground">Per sessione</dt>
            <dd className="text-right">{formatUsd(settings.budgetLimits.sessionUsd)}</dd>
            <dt className="text-muted-foreground">Per richiesta</dt>
            <dd className="text-right">{formatUsd(settings.budgetLimits.runUsd)}</dd>
            <dt className="text-muted-foreground">Iterazioni massime</dt>
            <dd className="text-right">{settings.agentLimits.maxIterationsDefault}</dd>
            <dt className="text-muted-foreground">Richieste per sessione</dt>
            <dd className="text-right">
              {settings.rateLimits.runsPerSessionPerHour}/ora · {settings.rateLimits.runsPerSessionPerDay}/giorno
            </dd>
          </dl>
        )}
      </Section>
    </div>
  );
}
