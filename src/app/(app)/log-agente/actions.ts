'use server';

import { revalidatePath } from 'next/cache';
import { ne } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/server/db/client';
import { aiCostReconciliations, aiModels } from '@/server/db/schema';
import { serverProviderEnv } from '@/server/agent-api/runtime';
import { checkAndRecord } from '@/server/providers/availability';
import { requireAdmin } from '@/server/security/session';
import { AuditService } from '@/server/services/audit-service';

const schema = z.strictObject({
  provider: z.enum(['anthropic', 'openai', 'gemini', 'ollama']),
  period: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'Periodo nel formato AAAA-MM'),
  realCostUsd: z.coerce.number().min(0).max(10_000),
  source: z.string().trim().min(3).max(200),
  evidencePath: z
    .string()
    .trim()
    .max(200)
    .regex(/^[\w./-]*$/, 'Percorso relativo nel repository (es. docs/evidence/costi/2026-12.png)')
    .optional(),
  note: z.string().trim().max(500).optional(),
});

/**
 * Registrazione di un COSTO REALE letto dalla console del fornitore (solo amministratore).
 * Serve a confrontare il costo stimato dall'app con quello effettivamente fatturato (correzione C09).
 */
export async function recordRealCostAction(
  _prev: { ok: boolean; message: string } | null,
  form: FormData,
): Promise<{ ok: boolean; message: string }> {
  const admin = await requireAdmin();
  const raw = Object.fromEntries(
    ['provider', 'period', 'realCostUsd', 'source', 'evidencePath', 'note']
      .map((k) => [k, String(form.get(k) ?? '').trim()])
      .filter(([, v]) => v !== ''),
  );
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return { ok: false, message: `${i?.path.join('.') || 'Valore'}: ${i?.message}` };
  }
  const v = parsed.data;
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.insert(aiCostReconciliations).values({
      provider: v.provider,
      period: v.period,
      realCostUsd: v.realCostUsd.toFixed(6),
      source: v.source,
      evidencePath: v.evidencePath ?? null,
      note: v.note ?? null,
      recordedBy: admin.userId,
    });
    await new AuditService(tx).record({
      actorType: 'admin',
      actorUserId: admin.userId,
      sessionId: admin.sessionId,
      action: 'cost.reconciliation.record',
      entityType: 'provider',
      entityId: v.provider,
      metadata: { period: v.period, realCostUsd: v.realCostUsd },
    });
  });
  revalidatePath('/log-agente/consumi');
  return { ok: true, message: 'Costo reale registrato.' };
}

/**
 * Verifica della disponibilità dei modelli (solo amministratore): interroga le API "models" dei fornitori con le
 * chiavi del server e salva l'esito in ai_models (correzione C06). Non genera testo: non consuma token.
 */
export async function refreshAvailabilityAction(): Promise<{ ok: boolean; message: string }> {
  const admin = await requireAdmin();
  const db = getDb();
  const models = await db
    .select({ provider: aiModels.provider, modelId: aiModels.modelId })
    .from(aiModels)
    .where(ne(aiModels.provider, 'mock'));
  const env = serverProviderEnv();
  const results = [];
  for (const m of models) results.push({ ...m, ...(await checkAndRecord(db, m, env)) });
  await new AuditService(db).record({
    actorType: 'admin',
    actorUserId: admin.userId,
    sessionId: admin.sessionId,
    action: 'models.availability.check',
    metadata: { results: results.map((r) => ({ model: `${r.provider}/${r.modelId}`, status: r.status })) },
  });
  revalidatePath('/log-agente/stato');
  const available = results.filter((r) => r.status === 'available').length;
  return {
    ok: true,
    message: `Verificati ${results.length} modelli: ${available} ${available === 1 ? 'disponibile' : 'disponibili'}.`,
  };
}
