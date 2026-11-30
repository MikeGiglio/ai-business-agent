-- Estensioni PostgreSQL richieste dallo schema (tutte disponibili su Neon).
-- pgcrypto: hash e uuid; pg_trgm: ricerca testuale per somiglianza; citext: email senza distinzione maiuscole/minuscole.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS citext;
