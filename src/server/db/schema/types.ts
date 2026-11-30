import { customType } from 'drizzle-orm/pg-core';

/** Tipo `citext` (testo senza distinzione maiuscole/minuscole) per le email. Richiede l'estensione citext. */
export const citext = customType<{ data: string }>({
  dataType() {
    return 'citext';
  },
});

/** Hash esadecimale SHA-256 (64 caratteri). */
export const sha256Hex = customType<{ data: string }>({
  dataType() {
    return 'char(64)';
  },
});
