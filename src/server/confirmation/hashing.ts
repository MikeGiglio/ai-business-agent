/**
 * Funzioni crittografiche della conferma umana (docs/01-architettura/harness-e-hitl.md §7).
 *
 * - argumentsHash: lega la conferma al tool e agli argomenti ESATTI (JSON canonico: l'ordine delle chiavi non conta).
 * - previewFingerprint: impronta dei dati letti per l'anteprima (valori + versioni). Se cambia → conferma non valida (C04).
 * - confirmationToken: HMAC dell'id della conferma con il segreto del server.
 *     · il modello non può calcolarlo (non conosce il segreto) né vederlo (viaggia solo in `_meta`, lato server);
 *     · l'harness può ricalcolarlo dopo un crash per ritentare in modo idempotente (C05);
 *     · da solo non basta: il server richiede anche lo stato `approved` nel DB, che solo il clic dell'utente imposta.
 *   Nel DB si salva solo sha256(token).
 */
import { createHmac } from 'node:crypto';
import { canonicalHash, sha256 } from '@/server/lib/canonical-json';

export const argumentsHash = (toolName: string, input: unknown): string =>
  canonicalHash({ tool: toolName, args: input });

export const previewFingerprint = (snapshot: unknown): string => canonicalHash(snapshot);

export const confirmationToken = (secret: string, confirmationId: string): string =>
  createHmac('sha256', secret).update(`novadesk-confirmation:${confirmationId}`).digest('base64url');

export const tokenHash = (token: string): string => sha256(token);
