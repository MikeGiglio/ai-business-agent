/**
 * Enum PostgreSQL del dominio. Ogni enum diventa un tipo nativo nel database:
 * il DB stesso rifiuta valori non previsti (difesa in profondità oltre alla validazione Zod).
 * Riferimento: docs/01-architettura/database.md §3.
 */
import { pgEnum } from 'drizzle-orm/pg-core';

export const userRole = pgEnum('user_role', ['admin', 'operator']);
export const sessionKind = pgEnum('session_kind', ['demo', 'test_sandbox', 'cli']);
export const sessionStatus = pgEnum('session_status', ['active', 'expired', 'revoked']);
export const customerType = pgEnum('customer_type', ['business', 'consumer']);
export const orderStatus = pgEnum('order_status', ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled']);
export const orderChannel = pgEnum('order_channel', ['seed', 'web_ui', 'agent']);
export const movementType = pgEnum('movement_type', [
  'initial_load',
  'sale',
  'cancellation_restock',
  'restock',
  'damage',
  'inventory_count',
  'return',
  'correction',
]);
export const actorType = pgEnum('actor_type', ['system', 'user', 'admin', 'agent', 'test_runner']);
export const aiProvider = pgEnum('ai_provider', ['anthropic', 'openai', 'gemini', 'ollama', 'mock']);
export const modelTier = pgEnum('model_tier', ['primary', 'advanced', 'alternative', 'local', 'test']);
export const availabilityStatus = pgEnum('availability_status', ['available', 'unavailable', 'unknown']);
export const runTrigger = pgEnum('run_trigger', ['chat', 'cli', 'test_runner']);
export const runStatus = pgEnum('run_status', [
  'running',
  'awaiting_confirmation',
  'interrupted',
  'completed',
  'stopped',
  'failed',
]);
export const stopReason = pgEnum('stop_reason', [
  'completed',
  'max_iterations',
  'run_timeout',
  'budget_exceeded',
  'token_limit',
  'consecutive_tool_errors',
  'loop_detected',
  'tools_unavailable',
  'provider_error',
  'output_truncated',
  'confirmation_expired',
  'cancelled_by_user',
  'internal_error',
]);
export const usageCompleteness = pgEnum('usage_completeness', ['complete', 'partial', 'unavailable']);
export const messageRole = pgEnum('message_role', ['user', 'assistant', 'tool']);
export const stepType = pgEnum('step_type', [
  'run_started',
  'model_request',
  'model_response',
  'tool_validation',
  'tool_call',
  'tool_result',
  'confirmation_requested',
  'confirmation_decided',
  'retry',
  'recovery',
  'error',
  'stop',
]);
export const stepStatus = pgEnum('step_status', ['started', 'completed', 'failed']);
export const toolAccess = pgEnum('tool_access', ['read', 'write']);
export const toolMode = pgEnum('tool_mode', ['preview', 'execute']);
export const toolOutcome = pgEnum('tool_outcome', [
  'success',
  'validation_error',
  'business_error',
  'confirmation_required',
  'confirmation_invalid',
  'confirmation_stale',
  'confirmation_expired',
  'idempotent_replay',
  'unauthorized',
  'internal_error',
  'timeout',
]);
export const confirmationStatus = pgEnum('confirmation_status', [
  'pending',
  'approved',
  'rejected',
  'expired',
  'invalidated',
  'consumed',
  'failed',
]);
export const usageSource = pgEnum('usage_source', ['reported', 'estimated', 'unavailable']);
export const callStatus = pgEnum('call_status', ['success', 'error', 'lost']);
export const budgetScope = pgEnum('budget_scope', ['global', 'access_code', 'session', 'run']);
export const reservationStatus = pgEnum('reservation_status', ['reserved', 'settled', 'released', 'expired_charged']);
export const testCategory = pgEnum('test_category', ['read', 'write', 'anomaly', 'security']);
export const testStatus = pgEnum('test_status', ['passed', 'failed', 'error']);
export const confirmationPolicy = pgEnum('confirmation_policy', [
  'none',
  'approve',
  'reject',
  'no_decision',
  'approve_after_expiry',
]);
export const appEnvironment = pgEnum('app_environment', ['local', 'preview', 'production']);
