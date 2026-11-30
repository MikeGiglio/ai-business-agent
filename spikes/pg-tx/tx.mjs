// SPIKE FASE 01 — transazioni interattive con node-postgres (stesso driver per Docker e Neon).
// Verifica: SELECT ... FOR UPDATE serializza due ordini concorrenti sull'ultimo pezzo;
// UPDATE condizionale atomico per la prenotazione del budget; vincolo UNIQUE per l'idempotenza.
import pg from 'pg';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
const q = (sql, p) => pool.query(sql, p);
await q(`DROP TABLE IF EXISTS inv, ord, budget; CREATE TABLE inv(sku text primary key, qty int not null check (qty >= 0));
         CREATE TABLE ord(id serial primary key, idem text unique not null, sku text, qty int);
         CREATE TABLE budget(id text primary key, limit_usd numeric(12,6) not null, spent numeric(12,6) not null default 0, reserved numeric(12,6) not null default 0, check (spent >= 0 and reserved >= 0));
         INSERT INTO inv VALUES ('MON-0001', 1); INSERT INTO budget(id, limit_usd) VALUES ('global', 0.010000);`);

async function placeOrder(idem, delayMs) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const { rows } = await c.query('SELECT qty FROM inv WHERE sku = $1 FOR UPDATE', ['MON-0001']);
    await new Promise((r) => setTimeout(r, delayMs)); // allarga la finestra di concorrenza
    if (rows[0].qty < 1) throw new Error('INSUFFICIENT_STOCK');
    await c.query('UPDATE inv SET qty = qty - 1 WHERE sku = $1', ['MON-0001']);
    await c.query('INSERT INTO ord(idem, sku, qty) VALUES ($1, $2, 1)', [idem, 'MON-0001']);
    await c.query('COMMIT');
    return 'OK';
  } catch (e) { await c.query('ROLLBACK'); return e.code === '23505' ? 'DUPLICATE_IDEMPOTENCY_KEY' : e.message; }
  finally { c.release(); }
}
const concurrent = await Promise.all([placeOrder('conf-A', 300), placeOrder('conf-B', 300)]);
const replay = await placeOrder('conf-A', 0);
const stock = (await q('SELECT qty FROM inv')).rows[0].qty;
const orders = (await q('SELECT count(*)::int n FROM ord')).rows[0].n;

// Prenotazione budget atomica: 10 richieste simultanee da 0.003 $ su un limite di 0.010 $ -> solo 3 passano.
const reserve = (amt) => q(`UPDATE budget SET reserved = reserved + $1 WHERE id = 'global' AND spent + reserved + $1 <= limit_usd RETURNING reserved`, [amt]).then((r) => r.rowCount === 1);
const res = await Promise.all(Array.from({ length: 10 }, () => reserve('0.003')));
const budgetRow = (await q(`SELECT reserved::text, limit_usd::text FROM budget`)).rows[0];
console.log(JSON.stringify({ concurrent, replay, stockAfter: stock, ordersCreated: orders, budgetReservationsGranted: res.filter(Boolean).length, budgetRow }, null, 2));
await pool.end();
