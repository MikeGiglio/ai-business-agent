/**
 * TOOL DISCOVERY / TOOL SELECTION — il catalogo dei tool di UN run, costruito da `tools/list` del server MCP.
 * Il modello vede solo nome, descrizione e schema d'ingresso; l'harness conserva anche la classificazione
 * lettura/scrittura (prudente: nel dubbio "scrittura") per decidere quando chiedere conferma.
 */
import type { DiscoveredTool } from '@/server/mcp-client/mcp-tool-gateway';
import type { ToolSpec } from '@/server/providers/model-provider';

export class ToolCatalog {
  private readonly byName: Map<string, DiscoveredTool>;

  constructor(readonly tools: DiscoveredTool[]) {
    this.byName = new Map(tools.map((t) => [t.name, t]));
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  get(name: string): DiscoveredTool | undefined {
    return this.byName.get(name);
  }

  /** true se il tool modifica dati (e quindi richiede la conferma dell'utente). Un tool sconosciuto è "scrittura". */
  isWrite(name: string): boolean {
    return this.byName.get(name)?.access !== 'read';
  }

  names(): string[] {
    return [...this.byName.keys()];
  }

  /** Ciò che viene inviato al modello. */
  specs(): ToolSpec[] {
    return this.tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));
  }
}
