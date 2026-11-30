'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { serverEnv } from '@/config/env';
import { SETTING_KEYS } from '@/config/defaults';
import { getDb } from '@/server/db/client';
import { requireAdmin } from '@/server/security/session';
import { AuditService } from '@/server/services/audit-service';
import { SettingsService } from '@/server/services/settings-service';

const PROVIDERS = ['anthropic', 'openai', 'gemini', 'ollama'] as const;

/**
 * Impostazioni GLOBALI: solo l'amministratore (il controllo è qui, sul server, non nell'interfaccia).
 * Il budget globale non può superare il tetto delle variabili d'ambiente (AI_MONTHLY_BUDGET_USD):
 * alzarlo oltre richiede una modifica deliberata della configurazione del server.
 */
export async function saveGlobalSettingsAction(
  _prev: { ok: boolean; message: string } | null,
  form: FormData,
): Promise<{ ok: boolean; message: string }> {
  const admin = await requireAdmin();
  const cap = serverEnv().AI_MONTHLY_BUDGET_USD;
  const schema = z.object({
    aiEnabled: z.boolean(),
    providers: z.array(z.enum(PROVIDERS)),
    globalMonthlyUsd: z.coerce.number().min(0).max(cap),
    accessCodeMonthlyUsd: z.coerce.number().min(0).max(cap),
    sessionUsd: z.coerce.number().min(0).max(cap),
    runUsd: z.coerce.number().min(0.001).max(1),
    maxIterationsDefault: z.coerce.number().int().min(1).max(15),
  });
  const parsed = schema.safeParse({
    aiEnabled: form.get('aiEnabled') === 'on',
    providers: form.getAll('providers'),
    globalMonthlyUsd: form.get('globalMonthlyUsd'),
    accessCodeMonthlyUsd: form.get('accessCodeMonthlyUsd'),
    sessionUsd: form.get('sessionUsd'),
    runUsd: form.get('runUsd'),
    maxIterationsDefault: form.get('maxIterationsDefault'),
  });
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      message: `Valore non valido (${first?.path.join('.')}): ${first?.message}. Tetto del budget: ${cap} $.`,
    };
  }
  const v = parsed.data;
  const db = getDb();
  await db.transaction(async (tx) => {
    const s = new SettingsService(tx);
    const current = await s.getAll();
    await s.set(SETTING_KEYS.aiEnabled, v.aiEnabled, admin.userId);
    await s.set(SETTING_KEYS.enabledProviders, v.providers, admin.userId);
    await s.set(
      SETTING_KEYS.budgetLimits,
      {
        ...current.budgetLimits,
        globalMonthlyUsd: v.globalMonthlyUsd,
        accessCodeMonthlyUsd: v.accessCodeMonthlyUsd,
        sessionUsd: v.sessionUsd,
        runUsd: v.runUsd,
      },
      admin.userId,
    );
    await s.set(
      SETTING_KEYS.agentLimits,
      {
        ...current.agentLimits,
        maxIterationsDefault: Math.min(v.maxIterationsDefault, current.agentLimits.maxIterationsCap),
      },
      admin.userId,
    );
    await new AuditService(tx).record({
      actorType: 'admin',
      actorUserId: admin.userId,
      sessionId: admin.sessionId,
      action: 'settings.update',
      metadata: {
        aiEnabled: v.aiEnabled,
        providers: v.providers,
        budget: { global: v.globalMonthlyUsd, run: v.runUsd },
      },
    });
  });
  revalidatePath('/', 'layout');
  return { ok: true, message: 'Impostazioni salvate.' };
}
