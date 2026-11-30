/**
 * I 3 tool di SCRITTURA. Nessuno di loro modifica i dati senza una conferma esplicita dell'utente:
 * la logica è in ../write-executor.ts (anteprima → conferma → esecuzione idempotente).
 */
import { cancelOrderInput, createOrderInput, updateStockInput } from '@/server/services/schemas';
import { WRITE_OPERATIONS } from '@/server/services/write-operations';
import { WriteTool } from '../tool';
import { executeWriteTool } from '../write-executor';
import { cancelOrderOutput, createOrderOutput, updateStockOutput } from './output-schemas';

const CONFIRMATION_NOTE =
  " Operazione di SCRITTURA: il sistema mostrerà all'utente un'anteprima e procederà solo dopo la sua conferma esplicita. " +
  "Non dichiarare mai l'operazione come eseguita prima di aver ricevuto l'esito.";

export const createOrderTool = new WriteTool(
  {
    name: 'create_order',
    title: 'Crea ordine',
    description:
      'Crea un nuovo ordine per un cliente esistente (codice CUS-xxxxx) con una o più righe (SKU e quantità). ' +
      'Prima verifica il cliente e la disponibilità con get_customer e check_stock.' +
      CONFIRMATION_NOTE,
    inputSchema: createOrderInput,
    outputSchema: createOrderOutput,
    effects:
      "In una transazione: inserisce l'ordine (stato confirmed) e le righe con il prezzo corrente, scala la giacenza dei prodotti, " +
      'registra un movimento di magazzino "sale" per riga. Idempotente per conferma.',
    example: { customer_code: 'CUS-00017', items: [{ sku: 'MON-0001', quantity: 5 }] },
  },
  WRITE_OPERATIONS.create_order,
  executeWriteTool as never,
);

export const cancelOrderTool = new WriteTool(
  {
    name: 'cancel_order',
    title: 'Annulla ordine',
    description:
      'Annulla un ordine non ancora spedito (stato pending o confirmed) indicando il motivo. Gli ordini spediti, consegnati o già annullati non si possono annullare.' +
      CONFIRMATION_NOTE,
    inputSchema: cancelOrderInput,
    outputSchema: cancelOrderOutput,
    effects:
      'In una transazione: imposta lo stato cancelled con data e motivo, rimette a magazzino le quantità di ogni riga, ' +
      'registra un movimento "cancellation_restock" per riga.',
    example: { order_number: 'ORD-2026-00238', reason: 'Il cliente ha cambiato idea' },
  },
  WRITE_OPERATIONS.cancel_order,
  executeWriteTool as never,
);

export const updateStockTool = new WriteTool(
  {
    name: 'update_stock',
    title: 'Aggiorna magazzino',
    description:
      'Varia la giacenza di un prodotto: quantity_change positivo per carichi (riassortimento, reso), negativo per scarichi (danni, rettifiche). ' +
      'La giacenza non può diventare negativa.' +
      CONFIRMATION_NOTE,
    inputSchema: updateStockInput,
    outputSchema: updateStockOutput,
    effects:
      'In una transazione: aggiorna la giacenza del prodotto e registra un movimento di magazzino con la causale indicata.',
    example: { sku: 'KBD-0003', quantity_change: 20, reason: 'restock', note: 'Consegna fornitore' },
  },
  WRITE_OPERATIONS.update_stock,
  executeWriteTool as never,
);
