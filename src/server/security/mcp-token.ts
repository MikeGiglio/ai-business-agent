/**
 * Token di accesso all'endpoint MCP (JWT HS256 firmato con MCP_TOKEN_SECRET, durata 5 minuti).
 *
 * L'harness lo crea per ogni run e lo manda come `Authorization: Bearer …`. Il server MCP prende la sessione
 * ESCLUSIVAMENTE da qui (claim `sid`): il modello non può scegliere su quale sessione lavorare.
 * Modulo condiviso tra harness e server MCP, quindi sta in `security/` e non in uno dei due.
 */
import { randomUUID } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { SessionContext } from '@/server/services/context';

export const MCP_AUDIENCE = 'novadesk-mcp';
export const MCP_ISSUER = 'ai-business-agent';
export type McpScope = 'tools:read' | 'tools:write';

export interface McpTokenClaims {
  session: SessionContext;
  runId: string | null;
  scopes: McpScope[];
}

const key = (secret: string) => new TextEncoder().encode(secret);

export async function issueMcpToken(secret: string, claims: McpTokenClaims, ttlSeconds = 300): Promise<string> {
  return new SignJWT({
    sid: claims.session.sessionId,
    role: claims.session.role,
    kind: claims.session.kind,
    acid: claims.session.accessCodeId,
    rid: claims.runId,
    scope: claims.scopes.join(' '),
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(claims.session.userId)
    .setAudience(MCP_AUDIENCE)
    .setIssuer(MCP_ISSUER)
    .setIssuedAt()
    .setJti(randomUUID())
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(key(secret));
}

/** Verifica firma, scadenza, audience e issuer. Restituisce null se il token non è valido (mai un'eccezione). */
export async function verifyMcpToken(secret: string, token: string): Promise<McpTokenClaims | null> {
  try {
    const { payload } = await jwtVerify(token, key(secret), {
      audience: MCP_AUDIENCE,
      issuer: MCP_ISSUER,
      algorithms: ['HS256'],
    });
    const scopes = String(payload.scope ?? '')
      .split(' ')
      .filter((s): s is McpScope => s === 'tools:read' || s === 'tools:write');
    if (typeof payload.sid !== 'string' || typeof payload.sub !== 'string') return null;
    const role = payload.role === 'admin' ? 'admin' : 'operator';
    const kind = payload.kind === 'cli' || payload.kind === 'test_sandbox' ? payload.kind : 'demo';
    return {
      session: {
        sessionId: payload.sid,
        userId: payload.sub,
        role,
        kind,
        accessCodeId: typeof payload.acid === 'string' ? payload.acid : null,
      },
      runId: typeof payload.rid === 'string' ? payload.rid : null,
      scopes,
    };
  } catch {
    return null;
  }
}
