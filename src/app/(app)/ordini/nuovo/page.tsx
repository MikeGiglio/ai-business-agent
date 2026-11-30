import type { Metadata } from 'next';
import Link from 'next/link';
import { NewOrderForm } from '@/components/app/new-order-form';
import { Page, PageHeader } from '@/components/app/primitives';
import { getDb } from '@/server/db/client';
import { CustomerService } from '@/server/services/customer-service';
import { ProductService } from '@/server/services/product-service';
import { pageSession } from '@/server/ui/page-session';

export const metadata: Metadata = { title: 'Nuovo ordine' };

export default async function NewOrderPage() {
  const ctx = await pageSession();
  const db = getDb();
  const customers = new CustomerService(db);
  const [c1, c2, products] = await Promise.all([
    customers.list(ctx, { limit: 100, offset: 0 }),
    customers.list(ctx, { limit: 100, offset: 100 }),
    new ProductService(db).list(ctx, { limit: 100 }),
  ]);
  return (
    <Page>
      <nav aria-label="Percorso" className="text-[13px] text-muted-foreground">
        <Link href="/ordini" className="hover:text-foreground">
          Ordini
        </Link>{' '}
        / Nuovo
      </nav>
      <PageHeader
        title="Nuovo ordine"
        finding="L’ordine viene creato solo dopo aver visto l’anteprima del server e averla confermata."
      />
      <NewOrderForm
        customers={[...c1, ...c2].map((c) => ({ code: c.customer_code, name: c.display_name }))}
        products={products.map((p) => ({ sku: p.sku, name: p.name, price: p.unit_price, available: p.available_qty }))}
      />
    </Page>
  );
}
