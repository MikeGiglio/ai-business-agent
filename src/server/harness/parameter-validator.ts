/**
 * PARAMETER VALIDATION lato harness (ADR-011): gli argomenti proposti dal modello vengono validati contro lo schema
 * JSON pubblicato DAL SERVER MCP (draft 2020-12, spike A) PRIMA di chiamare il tool. Così:
 * - un errore torna subito al modello, con indicazioni campo per campo, senza una chiamata di rete inutile;
 * - l'harness resta generico: non conosce i tool in anticipo, usa ciò che ha scoperto.
 * Il server rivalida comunque con Zod (difesa in profondità). I "format" (email, date) li controlla il server.
 */
import Ajv2020, { type ErrorObject, type ValidateFunction } from 'ajv/dist/2020';

export interface ValidationIssue {
  path: string;
  message: string;
}

export type ValidationOutcome = { ok: true } | { ok: false; issues: ValidationIssue[] };

export class ParameterValidator {
  private readonly ajv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false });
  private readonly compiled = new Map<string, ValidateFunction>();

  constructor(schemas: Array<{ name: string; inputSchema: Record<string, unknown> }>) {
    for (const s of schemas) {
      try {
        this.compiled.set(s.name, this.ajv.compile(s.inputSchema));
      } catch {
        // Uno schema non compilabile non deve bloccare il ciclo: la validazione resterà al server.
      }
    }
  }

  validate(toolName: string, args: unknown): ValidationOutcome {
    const fn = this.compiled.get(toolName);
    if (!fn) return { ok: true };
    if (fn(args)) return { ok: true };
    return { ok: false, issues: (fn.errors ?? []).map(ParameterValidator.describe) };
  }

  private static describe(e: ErrorObject): ValidationIssue {
    const path = e.instancePath ? e.instancePath.replace(/^\//, '').replace(/\//g, '.') : '(radice)';
    let message = e.message ?? 'valore non valido';
    if (e.keyword === 'additionalProperties') message = `campo non previsto: ${String(e.params.additionalProperty)}`;
    if (e.keyword === 'required') message = `campo obbligatorio mancante: ${String(e.params.missingProperty)}`;
    if (e.keyword === 'minimum') message = `deve essere almeno ${String(e.params.limit)}`;
    if (e.keyword === 'maximum') message = `deve essere al massimo ${String(e.params.limit)}`;
    if (e.keyword === 'pattern') message = `formato non valido (atteso ${String(e.params.pattern)})`;
    if (e.keyword === 'enum')
      message = `valore non ammesso; valori possibili: ${JSON.stringify(e.params.allowedValues)}`;
    return { path, message };
  }
}
