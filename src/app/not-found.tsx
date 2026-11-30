import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 p-8">
      <h1 className="text-[22px] leading-7 font-semibold">Pagina non trovata</h1>
      <p className="text-muted-foreground">
        L&apos;indirizzo non esiste, oppure l&apos;oggetto (un ordine, un cliente) non appartiene alla tua sessione
        demo.
      </p>
      <div>
        <Button asChild>
          <Link href="/panoramica">Torna alla panoramica</Link>
        </Button>
      </div>
    </main>
  );
}
