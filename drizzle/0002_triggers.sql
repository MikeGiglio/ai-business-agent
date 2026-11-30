-- Trigger del dominio (migrazione scritta a mano).

-- 1) VERSIONI DI RIGA (correzione C04).
--    A ogni modifica effettiva di prodotti, clienti, giacenze e ordini la colonna `version` aumenta di 1.
--    L'impronta delle anteprime di conferma include queste versioni: se una riga cambia dopo l'anteprima,
--    la conferma diventa non valida (CONFIRMATION_STALE).
CREATE OR REPLACE FUNCTION aba_bump_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN
    NEW.version := OLD.version + 1;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION aba_touch_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER products_bump_version BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION aba_bump_version();
--> statement-breakpoint
CREATE TRIGGER products_touch BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION aba_touch_updated_at();
--> statement-breakpoint
CREATE TRIGGER customers_bump_version BEFORE UPDATE ON customers FOR EACH ROW EXECUTE FUNCTION aba_bump_version();
--> statement-breakpoint
CREATE TRIGGER inventory_bump_version BEFORE UPDATE ON inventory FOR EACH ROW EXECUTE FUNCTION aba_bump_version();
--> statement-breakpoint
CREATE TRIGGER inventory_touch BEFORE UPDATE ON inventory FOR EACH ROW EXECUTE FUNCTION aba_touch_updated_at();
--> statement-breakpoint
CREATE TRIGGER orders_bump_version BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION aba_bump_version();
--> statement-breakpoint
CREATE TRIGGER orders_touch BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION aba_touch_updated_at();
--> statement-breakpoint

-- 2) LEDGER DEI CONSUMI AI SOLO-AGGIUNTA (correzione C01).
--    Nessuna modifica o cancellazione è ammessa: lo storico resta anche dopo reset o scadenza delle sessioni.
CREATE OR REPLACE FUNCTION aba_forbid_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'La tabella % è in sola aggiunta: % non consentito', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER ai_usage_ledger_append_only BEFORE UPDATE OR DELETE ON ai_usage_ledger
  FOR EACH ROW EXECUTE FUNCTION aba_forbid_change();
--> statement-breakpoint

-- 3) AUDIT SOLO-AGGIUNTA, con eliminazione consentita solo al job di conservazione (righe più vecchie di 90 giorni,
--    con il flag di sessione aba.allow_audit_purge = 'on' impostato esplicitamente dal job).
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON audit_logs FOR EACH ROW EXECUTE FUNCTION aba_forbid_change();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION aba_audit_purge_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF coalesce(current_setting('aba.allow_audit_purge', true), 'off') = 'on'
     AND OLD.occurred_at < now() - interval '90 days' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_logs: eliminazione consentita solo al job di conservazione (oltre 90 giorni)'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audit_logs_purge_guard BEFORE DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION aba_audit_purge_guard();
