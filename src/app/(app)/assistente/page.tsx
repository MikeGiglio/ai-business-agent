import type { Metadata } from 'next';
import { AssistantWorkspace, type InitialState } from '@/components/agent/assistant-workspace';
import { agentApi } from '@/server/agent-api/runtime';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Assistente AI' };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * ASSISTENTE AI — domanda: «Cosa sta facendo l'agente, e cosa devo decidere io?».
 * La domanda dalla barra in alto (?domanda=) viene solo PRECOMPILATA: l'invio resta un gesto dell'utente,
 * così aprire un link non fa mai spendere budget.
 */
export default async function AssistantPage({
  searchParams,
}: {
  searchParams: Promise<{ conversazione?: string; domanda?: string }>;
}) {
  const ctx = await pageSession();
  const sp = await searchParams;
  const api = agentApi();
  const [conversations, models] = await Promise.all([api.listConversations(ctx), api.listModels()]);
  const conv = sp.conversazione && UUID_RE.test(sp.conversazione) ? sp.conversazione : null;
  let initial: InitialState | null = null;
  if (conv && conversations.some((c) => c.id === conv)) {
    // Caricamento sul server: trascritto, passi e stato dell'ultimo run arrivano già con la pagina.
    const detail = await api.getConversation(ctx, conv);
    const last = detail.runs.at(-1);
    const [steps, run] = last
      ? await Promise.all([api.events(ctx, last.id, 0), api.describe(ctx, last.id)])
      : [[], null];
    initial = { detail, steps: steps as InitialState['steps'], run };
  }
  return (
    <AssistantWorkspace
      // Una istanza per conversazione: cambiando conversazione lo stato riparte pulito dai dati del server.
      key={initial?.detail.id ?? 'nuova'}
      initialConversations={conversations.map((c) => ({
        id: c.id,
        title: c.title,
        updatedAt: c.updatedAt.toISOString(),
      }))}
      initial={initial}
      initialPrompt={(sp.domanda ?? '').slice(0, 2000)}
      aiEnabled={models.aiEnabled}
      models={models.models.map((m) => ({
        provider: m.provider,
        modelId: m.modelId,
        displayName: m.displayName,
        enabled: m.enabled,
        configured: m.configured,
        isDefault: m.isDefault,
      }))}
    />
  );
}
