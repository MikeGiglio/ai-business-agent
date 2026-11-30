// Il contesto di sessione è definito in un modulo neutro (src/server/domain) perché lo usano anche
// harness e server MCP, che per regola architetturale non possono dipendere dai Business Services.
export type { Actor, SessionContext } from '@/server/domain/context';
