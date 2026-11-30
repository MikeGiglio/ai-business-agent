import 'server-only';
import { getDb } from '@/server/db/client';
import type { SessionContext } from '@/server/domain/context';
import { AuditService } from '@/server/services/audit-service';
import { isDomainError } from '@/server/services/errors';
import { InventoryService } from '@/server/services/inventory-service';
import { OrderService } from '@/server/services/order-service';

/**
 * Scritture MANUALI dal gestionale web (non dall'agente). Qui l'essere umano è già chi decide: si mostra comunque
 * l'anteprima del server (stessa funzione usata dal tool MCP) e la scrittura parte solo dopo il clic di conferma.
 * Ogni scrittura avviene in una transazione, con le righe bloccate, ed è registrata nell'audit (attore "user").
 */

export type WriteResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string };

async function guard<T>(fn: () => Promise<T>): Promise<WriteResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    // Solo gli errori di dominio (messaggi già pensati per l'utente) vengono mostrati; gli altri risalgono.
    if (isDomainError(e)) return { ok: false, code: e.code, message: e.message };
    throw e;
  }
}

export const previewCreateOrder = (ctx: SessionContext, input: unknown) =>
  guard(async () => (await new OrderService(getDb()).buildCreateSnapshot(ctx, input, { lock: false })).preview);

export const createOrderManual = (ctx: SessionContext, input: unknown, idempotencyKey: string) =>
  guard(() =>
    getDb().transaction(async (tx) => {
      const r = await new OrderService(tx).createOrder(ctx, input, {
        channel: 'web_ui',
        actor: 'user',
        idempotencyKey,
      });
      await new AuditService(tx).record({
        actorType: 'user',
        actorUserId: ctx.userId,
        sessionId: ctx.sessionId,
        action: 'order.create',
        entityType: 'order',
        entityId: String((r as { order_number?: string }).order_number ?? ''),
        metadata: { channel: 'web_ui' },
      });
      return r;
    }),
  );

export const previewCancelOrder = (ctx: SessionContext, input: unknown) =>
  guard(async () => (await new OrderService(getDb()).buildCancelSnapshot(ctx, input, { lock: false })).preview);

export const cancelOrderManual = (ctx: SessionContext, input: unknown) =>
  guard(() =>
    getDb().transaction(async (tx) => {
      const r = await new OrderService(tx).cancelOrder(ctx, input, { actor: 'user' });
      await new AuditService(tx).record({
        actorType: 'user',
        actorUserId: ctx.userId,
        sessionId: ctx.sessionId,
        action: 'order.cancel',
        entityType: 'order',
        entityId: String((input as { order_number?: string }).order_number ?? ''),
        metadata: { channel: 'web_ui' },
      });
      return r;
    }),
  );

export const previewAdjustStock = (ctx: SessionContext, input: unknown) =>
  guard(async () => (await new InventoryService(getDb()).buildAdjustSnapshot(ctx, input, { lock: false })).preview);

export const adjustStockManual = (ctx: SessionContext, input: unknown) =>
  guard(() =>
    getDb().transaction(async (tx) => {
      const r = await new InventoryService(tx).adjustStock(ctx, input, { actor: 'user' });
      await new AuditService(tx).record({
        actorType: 'user',
        actorUserId: ctx.userId,
        sessionId: ctx.sessionId,
        action: 'inventory.adjust',
        entityType: 'product',
        entityId: String((input as { sku?: string }).sku ?? ''),
        metadata: { channel: 'web_ui' },
      });
      return r;
    }),
  );
