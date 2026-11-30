/**
 * Contesto di sessione: ogni operazione di business lo riceve OBBLIGATORIAMENTE.
 * Il `sessionId` viene sempre dal cookie (UI) o dal token firmato (MCP), mai dai parametri scritti dall'utente
 * o dal modello: è così che si garantisce l'isolamento tra sessioni demo (correzione C03).
 */
export interface SessionContext {
  sessionId: string;
  userId: string;
  role: 'admin' | 'operator';
  kind: 'demo' | 'test_sandbox' | 'cli';
  accessCodeId: string | null;
}

/** Chi ha causato una modifica: finisce nei movimenti di magazzino e nell'audit. */
export type Actor = 'system' | 'user' | 'admin' | 'agent' | 'test_runner';
