/**
 * Le tre operazioni di SCRITTURA del dominio, descritte in modo uniforme. Le usano:
 * - il server MCP (modalità anteprima ed esecuzione dei tool create_order, cancel_order, update_stock);
 * - il servizio delle conferme (per ricontrollare l'impronta dei dati quando l'utente approva, correzione C04).
 *
 * buildPreview(lock=false) → anteprima e snapshot, nessuna scrittura.
 * buildPreview(lock=true)  → stesse letture ma con le righe BLOCCATE (dentro la transazione di scrittura).
 * commit(...)              → la scrittura vera e propria, sempre dentro una transazione.
 */
import type { z } from 'zod';
import type { DbOrTx, Tx } from '@/server/db/connection';
import type { Actor, SessionContext } from './context';
import { InventoryService } from './inventory-service';
import { OrderService } from './order-service';
import { cancelOrderInput, createOrderInput, updateStockInput } from './schemas';

export interface PreviewResult {
  preview: Record<string, unknown>;
  snapshot: Record<string, unknown>;
}

export interface CommitOptions {
  actor: Actor;
  confirmationId: string;
  toolExecutionId: string | null;
}

export interface WriteOperation<S extends z.ZodType = z.ZodType> {
  toolName: 'create_order' | 'cancel_order' | 'update_stock';
  schema: S;
  buildPreview(db: DbOrTx, ctx: SessionContext, input: z.output<S>, lock: boolean): Promise<PreviewResult>;
  commit(tx: Tx, ctx: SessionContext, input: z.output<S>, opts: CommitOptions): Promise<Record<string, unknown>>;
}

const createOrder: WriteOperation<typeof createOrderInput> = {
  toolName: 'create_order',
  schema: createOrderInput,
  async buildPreview(db, ctx, input, lock) {
    const r = await new OrderService(db).buildCreateSnapshot(ctx, input, { lock });
    return { preview: r.preview, snapshot: r.snapshot };
  },
  async commit(tx, ctx, input, opts) {
    // idempotencyKey = id della conferma: anche una seconda esecuzione della stessa conferma non crea un secondo ordine.
    return new OrderService(tx).createOrder(ctx, input, {
      channel: 'agent',
      actor: opts.actor,
      idempotencyKey: opts.confirmationId,
      confirmationId: opts.confirmationId,
      toolExecutionId: opts.toolExecutionId,
    });
  },
};

const cancelOrder: WriteOperation<typeof cancelOrderInput> = {
  toolName: 'cancel_order',
  schema: cancelOrderInput,
  async buildPreview(db, ctx, input, lock) {
    const r = await new OrderService(db).buildCancelSnapshot(ctx, input, { lock });
    return { preview: r.preview, snapshot: r.snapshot };
  },
  async commit(tx, ctx, input, opts) {
    return new OrderService(tx).cancelOrder(ctx, input, { actor: opts.actor, toolExecutionId: opts.toolExecutionId });
  },
};

const updateStock: WriteOperation<typeof updateStockInput> = {
  toolName: 'update_stock',
  schema: updateStockInput,
  async buildPreview(db, ctx, input, lock) {
    const r = await new InventoryService(db).buildAdjustSnapshot(ctx, input, { lock });
    return { preview: r.preview, snapshot: r.snapshot };
  },
  async commit(tx, ctx, input, opts) {
    return new InventoryService(tx).adjustStock(ctx, input, {
      actor: opts.actor,
      toolExecutionId: opts.toolExecutionId,
    });
  },
};

export const WRITE_OPERATIONS = {
  create_order: createOrder,
  cancel_order: cancelOrder,
  update_stock: updateStock,
} as const satisfies Record<string, WriteOperation>;

export type WriteToolName = keyof typeof WRITE_OPERATIONS;
export const isWriteTool = (name: string): name is WriteToolName => name in WRITE_OPERATIONS;
