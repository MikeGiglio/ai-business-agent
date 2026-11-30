import 'server-only';
import { waitUntil } from '@vercel/functions';
import { NextResponse } from 'next/server';
import type { RunEvent, RunEventSink } from '@/server/harness/events';
import { errorToResponseBody } from '@/server/http/api';

/**
 * Risposta di un'operazione che fa lavorare l'agente (avvio, ripresa dopo la conferma, recupero).
 *
 * - Se il client chiede `Accept: text/event-stream` → STREAMING SSE: la UI riceve in tempo reale ogni passo
 *   (chiamata al modello, chiamata MCP, token, costo) e alla fine l'evento `outcome`.
 * - Altrimenti → JSON unico a lavoro finito (comodo per script e test).
 *
 * Se il browser si disconnette, il lavoro CONTINUA (waitUntil): lo stato resta nel database e la UI
 * lo ricostruisce con GET /api/agent/runs/:id/events?after=<seq>.
 */
export function runResponse(
  request: Request,
  job: (sink: RunEventSink) => Promise<unknown>,
): Promise<Response> | Response {
  const wantsStream = (request.headers.get('accept') ?? '').includes('text/event-stream');
  if (!wantsStream) {
    return job({ emit: () => undefined }).then((result) =>
      NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } }),
    );
  }

  const encoder = new TextEncoder();
  let closed = false;
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | undefined;
  const write = (chunk: string) => {
    if (closed || !controllerRef) return;
    try {
      controllerRef.enqueue(encoder.encode(chunk));
    } catch {
      closed = true; // il client se n'è andato: si smette di scrivere, il lavoro prosegue
    }
  };
  const send = (event: string, data: unknown) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const sink: RunEventSink = { emit: (e: RunEvent) => send(e.type, e) };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controllerRef = controller;
      write(': connessione aperta\n\n');
      // Commento periodico: evita che proxy e browser chiudano una connessione "silenziosa".
      const heartbeat = setInterval(() => write(': ping\n\n'), 15_000);
      const work = job(sink)
        .then((result) => send('outcome', result))
        .catch((err: unknown) => {
          // Stessa traduzione delle risposte JSON: errori previsti con il loro codice, imprevisti con error_id.
          send('error', errorToResponseBody(err).body.error);
        })
        .finally(() => {
          clearInterval(heartbeat);
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              /* già chiuso */
            }
          }
        });
      // Su Vercel mantiene viva la funzione fino alla fine del run anche se il client si disconnette.
      waitUntil(work);
    },
    cancel() {
      closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
