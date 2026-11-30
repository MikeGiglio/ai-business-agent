/**
 * Modello a oggetti dei tool MCP (ADR-017).
 *
 *   NovaDeskTool (astratta)          nome, descrizione, schemi, annotazioni, effetti, esempio
 *     ├─ ReadTool                    esegue una lettura tramite un Business Service
 *     └─ WriteTool                   delega a WriteExecutor (anteprima / esecuzione con conferma)
 *
 * I tool NON accedono al database direttamente: chiamano i Business Services (stessa logica della UI).
 */
import type { z } from 'zod';
import type { Database } from '@/server/db/connection';
import type { ConfirmationService } from '@/server/confirmation/confirmation-service';
import type { McpScope } from '@/server/security/mcp-token';
import type { SessionContext } from '@/server/domain/context';
import type { WriteOperation } from '@/server/services/write-operations';

/** Chiavi `_meta` riservate al nostro harness (mai scritte dal modello). */
export const META = {
  mode: 'it.novadesk/mode',
  confirmationId: 'it.novadesk/confirmationId',
  confirmationToken: 'it.novadesk/confirmationToken',
  correlationId: 'it.novadesk/correlationId',
  toolCallId: 'it.novadesk/toolCallId',
  access: 'it.novadesk/access',
  requiresConfirmation: 'it.novadesk/requiresConfirmation',
  effects: 'it.novadesk/effects',
} as const;

export interface ToolContext {
  session: SessionContext;
  runId: string | null;
  scopes: McpScope[];
  correlationId: string | null;
  toolCallId: string | null;
  /** Guasti simulati (solo sandbox di test, scenario TS-13). */
  faults?: string[];
}

export interface ToolDeps {
  db: Database;
  confirmations: ConfirmationService;
  tokenSecret: string;
}

export type ToolOutcomeKind =
  | 'success'
  | 'validation_error'
  | 'business_error'
  | 'confirmation_required'
  | 'confirmation_invalid'
  | 'confirmation_stale'
  | 'confirmation_expired'
  | 'idempotent_replay'
  | 'unauthorized'
  | 'internal_error'
  | 'timeout';

export interface ToolOutcome {
  outcome: ToolOutcomeKind;
  isError: boolean;
  data: Record<string, unknown>;
  /** Breve testo leggibile (va in `content` della risposta MCP). */
  summary: string;
  errorCode?: string;
  confirmationId?: string | null;
  executionId?: string | null;
}

export interface ToolConfig<S extends z.ZodType> {
  name: string;
  title: string;
  description: string;
  inputSchema: S;
  outputSchema: z.ZodType;
  effects: string;
  example: Record<string, unknown>;
}

export abstract class NovaDeskTool<S extends z.ZodType = z.ZodType> {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: S;
  readonly outputSchema: z.ZodType;
  readonly effects: string;
  readonly example: Record<string, unknown>;
  abstract readonly access: 'read' | 'write';

  constructor(cfg: ToolConfig<S>) {
    this.name = cfg.name;
    this.title = cfg.title;
    this.description = cfg.description;
    this.inputSchema = cfg.inputSchema;
    this.outputSchema = cfg.outputSchema;
    this.effects = cfg.effects;
    this.example = cfg.example;
  }

  /** Annotazioni standard MCP: suggerimenti per i client (il nostro harness NON si fida solo di queste). */
  get annotations() {
    const write = this.access === 'write';
    return {
      title: this.title,
      readOnlyHint: !write,
      destructiveHint: write,
      idempotentHint: !write,
      openWorldHint: false,
    };
  }

  get meta(): Record<string, unknown> {
    return {
      [META.access]: this.access,
      [META.requiresConfirmation]: this.access === 'write',
      [META.effects]: this.effects,
    };
  }

  abstract run(
    deps: ToolDeps,
    tctx: ToolContext,
    input: z.output<S>,
    meta: Record<string, unknown>,
  ): Promise<ToolOutcome>;
}

export class ReadTool<S extends z.ZodType> extends NovaDeskTool<S> {
  readonly access = 'read' as const;
  constructor(
    cfg: ToolConfig<S>,
    private readonly handler: (
      deps: ToolDeps,
      tctx: ToolContext,
      input: z.output<S>,
    ) => Promise<Record<string, unknown>>,
    private readonly summarize: (data: Record<string, unknown>) => string,
  ) {
    super(cfg);
  }

  async run(deps: ToolDeps, tctx: ToolContext, input: z.output<S>): Promise<ToolOutcome> {
    const data = await this.handler(deps, tctx, input);
    return { outcome: 'success', isError: false, data, summary: this.summarize(data) };
  }
}

export class WriteTool<S extends z.ZodType> extends NovaDeskTool<S> {
  readonly access = 'write' as const;
  constructor(
    cfg: ToolConfig<S>,
    readonly operation: WriteOperation,
    private readonly executor: (
      tool: WriteTool<S>,
      deps: ToolDeps,
      tctx: ToolContext,
      input: z.output<S>,
      meta: Record<string, unknown>,
    ) => Promise<ToolOutcome>,
  ) {
    super(cfg);
  }

  run(deps: ToolDeps, tctx: ToolContext, input: z.output<S>, meta: Record<string, unknown>): Promise<ToolOutcome> {
    return this.executor(this, deps, tctx, input, meta);
  }
}
