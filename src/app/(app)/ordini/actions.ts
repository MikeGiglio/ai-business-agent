'use server';

import { revalidatePath } from 'next/cache';
import { requireSession } from '@/server/security/session';
import {
  adjustStockManual,
  cancelOrderManual,
  createOrderManual,
  previewAdjustStock,
  previewCancelOrder,
  previewCreateOrder,
} from '@/server/ui/manual-writes';

/*
 * Server Actions delle scritture manuali. Next verifica che la richiesta arrivi dalla stessa origine (CSRF);
 * la sessione viene sempre dal cookie. I dati inviati dal browser sono validati dai servizi con Zod.
 */

export async function previewCreateOrderAction(input: unknown) {
  return previewCreateOrder(await requireSession(), input);
}

export async function createOrderAction(input: unknown, idempotencyKey: string) {
  const r = await createOrderManual(await requireSession(), input, String(idempotencyKey).slice(0, 80));
  if (r.ok) revalidatePath('/', 'layout');
  return r;
}

export async function previewCancelOrderAction(input: unknown) {
  return previewCancelOrder(await requireSession(), input);
}

export async function cancelOrderAction(input: unknown) {
  const r = await cancelOrderManual(await requireSession(), input);
  if (r.ok) revalidatePath('/', 'layout');
  return r;
}

export async function previewAdjustStockAction(input: unknown) {
  return previewAdjustStock(await requireSession(), input);
}

export async function adjustStockAction(input: unknown) {
  const r = await adjustStockManual(await requireSession(), input);
  if (r.ok) revalidatePath('/', 'layout');
  return r;
}
