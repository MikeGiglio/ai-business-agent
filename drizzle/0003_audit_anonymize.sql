-- Correzione emersa dai test di integrazione della FASE 04.
-- Problema: quando la pulizia elimina un utente demo, la FK audit_logs.actor_user_id (ON DELETE SET NULL)
-- esegue un UPDATE su audit_logs, che il trigger "solo aggiunta" bloccava → la pulizia falliva.
-- Soluzione: è consentito UN SOLO tipo di UPDATE, l'anonimizzazione actor_user_id → NULL dovuta alla FK;
-- qualsiasi altra modifica resta vietata. (Le migrazioni già applicate non si modificano: se ne aggiunge una nuova.)
CREATE OR REPLACE FUNCTION aba_audit_update_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.actor_user_id IS NOT NULL AND NEW.actor_user_id IS NULL
     AND (NEW.id, NEW.occurred_at, NEW.actor_type, NEW.session_id, NEW.action, NEW.entity_type,
          NEW.entity_id, NEW.metadata, NEW.ip_hash, NEW.request_id)
         IS NOT DISTINCT FROM
         (OLD.id, OLD.occurred_at, OLD.actor_type, OLD.session_id, OLD.action, OLD.entity_type,
          OLD.entity_id, OLD.metadata, OLD.ip_hash, OLD.request_id) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'La tabella audit_logs è in sola aggiunta: UPDATE non consentito'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS audit_logs_no_update ON audit_logs;
--> statement-breakpoint
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON audit_logs FOR EACH ROW EXECUTE FUNCTION aba_audit_update_guard();
