import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { AdminLoginForm, DemoCodeForm, OpenDemoButton } from '@/components/access/access-forms';
import { PreviewReceipt, type ReceiptData } from '@/components/access/preview-receipt';
import { BrandMark } from '@/components/shell/brand-mark';
import { ThemeToggle } from '@/components/shell/theme-toggle';
import { Button } from '@/components/ui/button';
import { serverEnv } from '@/config/env';
import { currentSession } from '@/server/security/session';

export const dynamic = 'force-dynamic';

/** Anteprima REALE: è quella calcolata dal server nella prova del 30/11/2026 (docs/evidence/fase-08, prompt v3). */
const REAL_PREVIEW: ReceiptData = {
  title: 'Nuovo ordine',
  customer: { customer_code: 'CUS-00017', name: 'Ferri & Bianchi Studio Associato' },
  lines: [
    {
      sku: 'MON-0001',
      name: 'Monitor NovaView 27" QHD IPS',
      quantity: 2,
      unit_price: 289,
      line_total: 578,
      stock_before: 40,
      stock_after: 38,
    },
  ],
  totals: { subtotal: 578, vat: 127.16, total: 705.16 },
  warnings: [],
};

const FLOW = [
  {
    title: 'Fai la domanda',
    text: '«Crea un ordine di 2 MON-0001 per CUS-00017»: in italiano, come la diresti a un collega.',
  },
  {
    title: "L'agente verifica con gli strumenti",
    text: 'Cliente, disponibilità e prezzi arrivano dal database tramite 10 strumenti MCP: 7 di lettura, 3 di scrittura.',
  },
  {
    title: 'Il server prepara un’anteprima',
    text: 'Calcolata sui dati veri, non scritta dal modello. Se nel frattempo cambia una giacenza, l’anteprima non vale più.',
  },
  {
    title: 'Decidi tu',
    text: 'Niente viene scritto finché non premi Approva. Ogni passo, token e costo resta nel log.',
  },
];

export default async function HomePage({ searchParams }: { searchParams: Promise<{ sessione?: string }> }) {
  const [ctx, params] = await Promise.all([currentSession(), searchParams]);
  const openAccess = serverEnv().DEMO_OPEN_ACCESS;
  return (
    <div className="min-h-dvh bg-background">
      <header className="mx-auto flex h-14 max-w-[1200px] items-center justify-between px-4 md:px-8">
        <div className="flex items-center gap-2.5">
          <BrandMark size={24} />
          <span className="font-semibold">NovaDesk</span>
        </div>
        <ThemeToggle />
      </header>

      <main className="mx-auto max-w-[1200px] px-4 md:px-8">
        <section className="grid grid-cols-[minmax(0,1fr)] items-start gap-10 pt-10 pb-16 lg:grid-cols-[minmax(0,1fr)_440px] lg:gap-16 lg:pt-20 lg:pb-24">
          <div className="flex flex-col gap-6">
            <h1 className="max-w-[20ch] text-[34px] leading-[1.08] font-semibold tracking-[-0.025em] md:text-[48px]">
              Un agente che chiede prima di scrivere
            </h1>
            <p className="max-w-[56ch] text-[17px] leading-7">
              Il gestionale di NovaDesk, rivenditore di tecnologia per l&apos;ufficio: l&apos;assistente AI consulta
              catalogo, magazzino, clienti e ordini, e prima di ogni modifica ti mostra l&apos;anteprima calcolata dal
              server da approvare.
            </p>
            {params.sessione === 'scaduta' && !ctx && (
              <p role="status" className="max-w-[56ch] rounded-md bg-pill-warning px-3 py-2 text-pill-warning-ink">
                {openAccess
                  ? 'La sessione è scaduta o non è valida: entra di nuovo nella demo.'
                  : 'La sessione è scaduta o non è valida: inserisci di nuovo il codice demo.'}
              </p>
            )}
            {ctx ? (
              <div className="flex flex-col gap-2">
                <Button asChild className="h-10 self-start px-4">
                  <Link href="/panoramica">
                    Apri il gestionale <ArrowRight className="size-4" />
                  </Link>
                </Button>
                <p className="text-[13px] text-muted-foreground">Hai già una sessione attiva su questo browser.</p>
              </div>
            ) : openAccess ? (
              <OpenDemoButton />
            ) : (
              <DemoCodeForm />
            )}
          </div>
          <figure className="flex flex-col gap-3">
            <PreviewReceipt data={REAL_PREVIEW} />
            <figcaption className="text-[13px] text-muted-foreground">
              Anteprima reale della prova del 30 novembre 2026: l&apos;ordine è partito solo dopo il clic su Approva.
            </figcaption>
          </figure>
        </section>

        <section aria-labelledby="come-lavora" className="grid gap-8 border-t py-14 lg:grid-cols-[1fr_2fr] lg:gap-16">
          <h2 id="come-lavora" className="text-[24px] leading-8 font-semibold tracking-[-0.01em]">
            Come lavora l&apos;agente
          </h2>
          <ol className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
            {FLOW.map((s) => (
              <li key={s.title} className="flex flex-col gap-1">
                <p className="font-semibold">{s.title}</p>
                <p className="text-muted-foreground">{s.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="progetto" className="grid gap-8 border-t py-14 lg:grid-cols-[1fr_2fr] lg:gap-16">
          <h2 id="progetto" className="text-[24px] leading-8 font-semibold tracking-[-0.01em]">
            Il progetto
          </h2>
          <div className="grid gap-6 sm:grid-cols-2">
            <p>
              Project Work 26 del corso di laurea L-31: un server MCP e un ciclo agentico scritto a mano, senza
              framework, con limiti di iterazioni, budget e conferma umana. Il codice e la documentazione sono nella
              sezione Documentazione dopo l&apos;accesso.
            </p>
            <p className="text-muted-foreground">
              NovaDesk S.r.l. è un&apos;impresa interamente fittizia. Persone, aziende, prodotti e ordini sono dati
              sintetici, generati per questo progetto; le email usano domini di esempio. Ogni riferimento a imprese
              reali è casuale.
            </p>
          </div>
        </section>

        <section aria-labelledby="amministrazione" className="border-t py-10">
          <details className="group">
            <summary className="cursor-pointer list-none text-[14px] text-muted-foreground hover:text-foreground">
              <h2 id="amministrazione" className="inline font-normal">
                Accesso amministratore
              </h2>
            </summary>
            <div className="pt-4">
              <AdminLoginForm />
            </div>
          </details>
        </section>
      </main>

      <footer className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-2 px-4 py-6 text-[13px] text-muted-foreground md:px-8">
        <span>AI Business Agent · NovaDesk</span>
        <span>Project Work 26 · L-31</span>
      </footer>
    </div>
  );
}
