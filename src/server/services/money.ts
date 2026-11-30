/**
 * Calcoli monetari in CENTESIMI INTERI: con i numeri decimali in virgola mobile 0,1 + 0,2 ≠ 0,3.
 * Il database usa numeric(12,2); qui si converte da/verso stringa senza perdite.
 */
export const toCents = (value: string | number): number => {
  const s = typeof value === 'number' ? value.toFixed(2) : value;
  const [intPart = '0', decPart = ''] = s.trim().split('.');
  const sign = intPart.startsWith('-') ? -1 : 1;
  const cents = Math.abs(Number(intPart)) * 100 + Number((decPart + '00').slice(0, 2));
  return sign * cents;
};

export const centsToDecimal = (cents: number): string => {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
};

/** IVA di una riga, arrotondata al centesimo (stessa regola del generatore dei dati). */
export const vatCents = (lineCents: number, vatRate: number): number => Math.round((lineCents * vatRate) / 100);

export const centsToNumber = (cents: number): number => cents / 100;
