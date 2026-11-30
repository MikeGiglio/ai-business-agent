CREATE TYPE "public"."actor_type" AS ENUM('system', 'user', 'admin', 'agent', 'test_runner');--> statement-breakpoint
CREATE TYPE "public"."ai_provider" AS ENUM('anthropic', 'openai', 'gemini', 'ollama', 'mock');--> statement-breakpoint
CREATE TYPE "public"."app_environment" AS ENUM('local', 'preview', 'production');--> statement-breakpoint
CREATE TYPE "public"."availability_status" AS ENUM('available', 'unavailable', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."budget_scope" AS ENUM('global', 'access_code', 'session', 'run');--> statement-breakpoint
CREATE TYPE "public"."call_status" AS ENUM('success', 'error', 'lost');--> statement-breakpoint
CREATE TYPE "public"."confirmation_policy" AS ENUM('none', 'approve', 'reject', 'no_decision', 'approve_after_expiry');--> statement-breakpoint
CREATE TYPE "public"."confirmation_status" AS ENUM('pending', 'approved', 'rejected', 'expired', 'invalidated', 'consumed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."customer_type" AS ENUM('business', 'consumer');--> statement-breakpoint
CREATE TYPE "public"."message_role" AS ENUM('user', 'assistant', 'tool');--> statement-breakpoint
CREATE TYPE "public"."model_tier" AS ENUM('primary', 'advanced', 'alternative', 'local', 'test');--> statement-breakpoint
CREATE TYPE "public"."movement_type" AS ENUM('initial_load', 'sale', 'cancellation_restock', 'restock', 'damage', 'inventory_count', 'return', 'correction');--> statement-breakpoint
CREATE TYPE "public"."order_channel" AS ENUM('seed', 'web_ui', 'agent');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('pending', 'confirmed', 'shipped', 'delivered', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."reservation_status" AS ENUM('reserved', 'settled', 'released', 'expired_charged');--> statement-breakpoint
CREATE TYPE "public"."run_status" AS ENUM('running', 'awaiting_confirmation', 'interrupted', 'completed', 'stopped', 'failed');--> statement-breakpoint
CREATE TYPE "public"."run_trigger" AS ENUM('chat', 'cli', 'test_runner');--> statement-breakpoint
CREATE TYPE "public"."session_kind" AS ENUM('demo', 'test_sandbox', 'cli');--> statement-breakpoint
CREATE TYPE "public"."session_status" AS ENUM('active', 'expired', 'revoked');--> statement-breakpoint
CREATE TYPE "public"."step_status" AS ENUM('started', 'completed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."step_type" AS ENUM('run_started', 'model_request', 'model_response', 'tool_validation', 'tool_call', 'tool_result', 'confirmation_requested', 'confirmation_decided', 'retry', 'recovery', 'error', 'stop');--> statement-breakpoint
CREATE TYPE "public"."stop_reason" AS ENUM('completed', 'max_iterations', 'run_timeout', 'budget_exceeded', 'token_limit', 'consecutive_tool_errors', 'loop_detected', 'tools_unavailable', 'provider_error', 'output_truncated', 'confirmation_expired', 'cancelled_by_user', 'internal_error');--> statement-breakpoint
CREATE TYPE "public"."test_category" AS ENUM('read', 'write', 'anomaly', 'security');--> statement-breakpoint
CREATE TYPE "public"."test_status" AS ENUM('passed', 'failed', 'error');--> statement-breakpoint
CREATE TYPE "public"."tool_access" AS ENUM('read', 'write');--> statement-breakpoint
CREATE TYPE "public"."tool_mode" AS ENUM('preview', 'execute');--> statement-breakpoint
CREATE TYPE "public"."tool_outcome" AS ENUM('success', 'validation_error', 'business_error', 'confirmation_required', 'confirmation_invalid', 'confirmation_stale', 'confirmation_expired', 'idempotent_replay', 'unauthorized', 'internal_error', 'timeout');--> statement-breakpoint
CREATE TYPE "public"."usage_completeness" AS ENUM('complete', 'partial', 'unavailable');--> statement-breakpoint
CREATE TYPE "public"."usage_source" AS ENUM('reported', 'estimated', 'unavailable');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('admin', 'operator');--> statement-breakpoint
CREATE TABLE "access_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"label" varchar(80) NOT NULL,
	"code_hash" char(64) NOT NULL,
	"max_sessions" integer DEFAULT 20 NOT NULL,
	"sessions_created" integer DEFAULT 0 NOT NULL,
	"monthly_budget_usd" numeric(10, 4) DEFAULT '5' NOT NULL,
	"session_budget_usd" numeric(10, 4) DEFAULT '2' NOT NULL,
	"expires_at" timestamp with time zone,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "access_codes_code_hash_unique" UNIQUE("code_hash"),
	CONSTRAINT "access_codes_max_sessions_chk" CHECK ("access_codes"."max_sessions" > 0),
	CONSTRAINT "access_codes_sessions_created_chk" CHECK ("access_codes"."sessions_created" >= 0 AND "access_codes"."sessions_created" <= "access_codes"."max_sessions"),
	CONSTRAINT "access_codes_budget_chk" CHECK ("access_codes"."monthly_budget_usd" >= 0 AND "access_codes"."session_budget_usd" >= 0)
);
--> statement-breakpoint
CREATE TABLE "ai_models" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" "ai_provider" NOT NULL,
	"model_id" varchar(120) NOT NULL,
	"display_name" varchar(120) NOT NULL,
	"tier" "model_tier" NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"supports_tools" boolean DEFAULT true NOT NULL,
	"context_window" integer NOT NULL,
	"max_output_tokens" integer NOT NULL,
	"default_max_output_tokens" integer DEFAULT 2048 NOT NULL,
	"pricing" jsonb NOT NULL,
	"pricing_source_url" text,
	"pricing_verified_at" date,
	"request_options" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"availability_status" "availability_status" DEFAULT 'unknown' NOT NULL,
	"availability_checked_at" timestamp with time zone,
	"availability_detail" text,
	"notes" text,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_models_provider_model_uq" UNIQUE("provider","model_id"),
	CONSTRAINT "ai_models_limits_chk" CHECK ("ai_models"."context_window" > 0 AND "ai_models"."max_output_tokens" > 0 AND "ai_models"."default_max_output_tokens" > 0 AND "ai_models"."default_max_output_tokens" <= "ai_models"."max_output_tokens")
);
--> statement-breakpoint
CREATE TABLE "app_settings" (
	"key" varchar(80) PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(60) NOT NULL,
	"name" varchar(80) NOT NULL,
	"description" text,
	CONSTRAINT "categories_slug_unique" UNIQUE("slug"),
	CONSTRAINT "categories_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_code" varchar(10) NOT NULL,
	"customer_type" "customer_type" NOT NULL,
	"company_name" varchar(140),
	"first_name" varchar(60) NOT NULL,
	"last_name" varchar(60) NOT NULL,
	"email" "citext" NOT NULL,
	"city" varchar(80) NOT NULL,
	"province" char(2) NOT NULL,
	"region" varchar(40) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_customer_code_unique" UNIQUE("customer_code"),
	CONSTRAINT "customers_email_unique" UNIQUE("email"),
	CONSTRAINT "customers_code_format_chk" CHECK ("customers"."customer_code" ~ '^CUS-[0-9]{5}$'),
	CONSTRAINT "customers_email_domain_chk" CHECK ("customers"."email"::text ~* '@example\.(com|org)$'),
	CONSTRAINT "customers_business_company_chk" CHECK ("customers"."customer_type" <> 'business' OR "customers"."company_name" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "demo_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"access_code_id" uuid,
	"kind" "session_kind" DEFAULT 'demo' NOT NULL,
	"token_hash" char(64) NOT NULL,
	"status" "session_status" DEFAULT 'active' NOT NULL,
	"preferences" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"next_order_seq" integer DEFAULT 1001 NOT NULL,
	"data_version" integer DEFAULT 1 NOT NULL,
	"reset_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "demo_sessions_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "demo_sessions_id_user_uq" UNIQUE("id","user_id"),
	CONSTRAINT "demo_sessions_expiry_chk" CHECK ("demo_sessions"."expires_at" > "demo_sessions"."created_at"),
	CONSTRAINT "demo_sessions_seq_chk" CHECK ("demo_sessions"."next_order_seq" > 0)
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sku" varchar(12) NOT NULL,
	"name" varchar(140) NOT NULL,
	"description" text NOT NULL,
	"category_id" uuid NOT NULL,
	"brand" varchar(60) NOT NULL,
	"unit_price" numeric(10, 2) NOT NULL,
	"vat_rate" numeric(4, 2) DEFAULT '22.00' NOT NULL,
	"attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "products_sku_unique" UNIQUE("sku"),
	CONSTRAINT "products_sku_format_chk" CHECK ("products"."sku" ~ '^[A-Z]{3}-[0-9]{4}$'),
	CONSTRAINT "products_price_chk" CHECK ("products"."unit_price" > 0),
	CONSTRAINT "products_vat_chk" CHECK ("products"."vat_rate" >= 0 AND "products"."vat_rate" <= 30)
);
--> statement-breakpoint
CREATE TABLE "rate_limit_counters" (
	"key" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "rate_limit_counters_key_window_start_pk" PRIMARY KEY("key","window_start")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"role" "user_role" NOT NULL,
	"display_name" varchar(80) NOT NULL,
	"email" "citext",
	"password_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_login_at" timestamp with time zone,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_admin_credentials_chk" CHECK ("users"."role" <> 'admin' OR ("users"."email" IS NOT NULL AND "users"."password_hash" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "agent_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"title" varchar(140) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_conversations_session_id_uq" UNIQUE("session_id","id")
);
--> statement-breakpoint
CREATE TABLE "agent_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"run_id" uuid,
	"seq" integer NOT NULL,
	"role" "message_role" NOT NULL,
	"content" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_messages_conversation_seq_uq" UNIQUE("conversation_id","seq")
);
--> statement-breakpoint
CREATE TABLE "agent_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"trigger" "run_trigger" NOT NULL,
	"client_request_id" uuid NOT NULL,
	"provider" "ai_provider" NOT NULL,
	"model_id" varchar(120) NOT NULL,
	"prompt_version" varchar(20) NOT NULL,
	"status" "run_status" DEFAULT 'running' NOT NULL,
	"stop_reason" "stop_reason",
	"iteration_count" integer DEFAULT 0 NOT NULL,
	"limits" jsonb NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cache_read_tokens" integer DEFAULT 0 NOT NULL,
	"estimated_cost_usd" numeric(14, 6) DEFAULT '0' NOT NULL,
	"usage_completeness" "usage_completeness" DEFAULT 'complete' NOT NULL,
	"writes_proposed" integer DEFAULT 0 NOT NULL,
	"lease_owner" uuid,
	"lease_expires_at" timestamp with time zone,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"duration_ms" integer,
	"error_code" varchar(60),
	"error_message_safe" varchar(500),
	CONSTRAINT "agent_runs_session_id_uq" UNIQUE("session_id","id"),
	CONSTRAINT "agent_runs_session_client_request_uq" UNIQUE("session_id","client_request_id"),
	CONSTRAINT "agent_runs_stop_reason_chk" CHECK (("agent_runs"."status" IN ('completed', 'stopped', 'failed')) = ("agent_runs"."stop_reason" IS NOT NULL)),
	CONSTRAINT "agent_runs_counters_chk" CHECK ("agent_runs"."iteration_count" >= 0 AND "agent_runs"."input_tokens" >= 0 AND "agent_runs"."output_tokens" >= 0)
);
--> statement-breakpoint
CREATE TABLE "agent_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"step_key" varchar(160) NOT NULL,
	"iteration" integer NOT NULL,
	"type" "step_type" NOT NULL,
	"status" "step_status" NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"duration_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "agent_steps_run_seq_uq" UNIQUE("run_id","seq"),
	CONSTRAINT "agent_steps_run_key_uq" UNIQUE("run_id","step_key")
);
--> statement-breakpoint
CREATE TABLE "inventory" (
	"session_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity_on_hand" integer NOT NULL,
	"reorder_level" integer DEFAULT 5 NOT NULL,
	"location" varchar(20) NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_session_id_product_id_pk" PRIMARY KEY("session_id","product_id"),
	CONSTRAINT "inventory_qty_chk" CHECK ("inventory"."quantity_on_hand" >= 0),
	CONSTRAINT "inventory_reorder_chk" CHECK ("inventory"."reorder_level" >= 0)
);
--> statement-breakpoint
CREATE TABLE "inventory_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"movement_type" "movement_type" NOT NULL,
	"quantity_delta" integer NOT NULL,
	"quantity_after" integer NOT NULL,
	"order_id" uuid,
	"tool_execution_id" uuid,
	"actor_type" "actor_type" NOT NULL,
	"reason" varchar(300),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_movements_delta_chk" CHECK ("inventory_movements"."quantity_delta" <> 0),
	CONSTRAINT "inventory_movements_after_chk" CHECK ("inventory_movements"."quantity_after" >= 0)
);
--> statement-breakpoint
CREATE TABLE "mcp_tool_executions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"run_id" uuid,
	"correlation_id" varchar(200),
	"tool_name" varchar(60) NOT NULL,
	"access" "tool_access" NOT NULL,
	"mode" "tool_mode" NOT NULL,
	"arguments" jsonb NOT NULL,
	"arguments_hash" char(64) NOT NULL,
	"outcome" "tool_outcome" NOT NULL,
	"result" jsonb,
	"error_code" varchar(60),
	"confirmation_id" uuid,
	"duration_ms" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mcp_tool_executions_session_id_uq" UNIQUE("session_id","id")
);
--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price" numeric(10, 2) NOT NULL,
	"vat_rate" numeric(4, 2) NOT NULL,
	"line_total" numeric(12, 2) NOT NULL,
	CONSTRAINT "order_items_order_product_uq" UNIQUE("order_id","product_id"),
	CONSTRAINT "order_items_qty_chk" CHECK ("order_items"."quantity" BETWEEN 1 AND 1000),
	CONSTRAINT "order_items_price_chk" CHECK ("order_items"."unit_price" > 0),
	CONSTRAINT "order_items_line_total_chk" CHECK ("order_items"."line_total" = "order_items"."quantity" * "order_items"."unit_price")
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"order_number" varchar(20) NOT NULL,
	"customer_id" uuid NOT NULL,
	"status" "order_status" NOT NULL,
	"channel" "order_channel" NOT NULL,
	"subtotal" numeric(12, 2) NOT NULL,
	"vat_amount" numeric(12, 2) NOT NULL,
	"total" numeric(12, 2) NOT NULL,
	"notes" varchar(500),
	"idempotency_key" uuid,
	"confirmation_id" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancellation_reason" varchar(300),
	CONSTRAINT "orders_session_id_uq" UNIQUE("session_id","id"),
	CONSTRAINT "orders_session_number_uq" UNIQUE("session_id","order_number"),
	CONSTRAINT "orders_session_idempotency_uq" UNIQUE("session_id","idempotency_key"),
	CONSTRAINT "orders_number_format_chk" CHECK ("orders"."order_number" ~ '^ORD-[0-9]{4}-[0-9]{5}$'),
	CONSTRAINT "orders_amounts_chk" CHECK ("orders"."subtotal" >= 0 AND "orders"."vat_amount" >= 0 AND "orders"."total" = "orders"."subtotal" + "orders"."vat_amount"),
	CONSTRAINT "orders_cancelled_chk" CHECK (("orders"."status" = 'cancelled') = ("orders"."cancelled_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "pending_confirmations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"run_id" uuid,
	"tool_call_id" varchar(120),
	"tool_name" varchar(60) NOT NULL,
	"arguments" jsonb NOT NULL,
	"arguments_hash" char(64) NOT NULL,
	"preview" jsonb NOT NULL,
	"preview_snapshot" jsonb NOT NULL,
	"preview_fingerprint" char(64) NOT NULL,
	"status" "confirmation_status" DEFAULT 'pending' NOT NULL,
	"token_hash" char(64),
	"result" jsonb,
	"invalidated_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"decided_at" timestamp with time zone,
	"decided_by_actor" "actor_type",
	"consumed_at" timestamp with time zone,
	CONSTRAINT "pending_confirmations_session_id_uq" UNIQUE("session_id","id"),
	CONSTRAINT "pending_confirmations_expiry_chk" CHECK ("pending_confirmations"."expires_at" > "pending_confirmations"."created_at"),
	CONSTRAINT "pending_confirmations_consumed_chk" CHECK ("pending_confirmations"."status" <> 'consumed' OR "pending_confirmations"."consumed_at" IS NOT NULL),
	CONSTRAINT "pending_confirmations_approved_token_chk" CHECK ("pending_confirmations"."status" NOT IN ('approved', 'consumed') OR "pending_confirmations"."token_hash" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "ai_cost_reconciliations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" "ai_provider" NOT NULL,
	"period" varchar(10) NOT NULL,
	"real_cost_usd" numeric(14, 6) NOT NULL,
	"source" text NOT NULL,
	"evidence_path" text,
	"note" text,
	"recorded_by" uuid,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_cost_reconciliations_cost_chk" CHECK ("ai_cost_reconciliations"."real_cost_usd" >= 0)
);
--> statement-breakpoint
CREATE TABLE "ai_usage_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider" "ai_provider" NOT NULL,
	"model_id" varchar(120) NOT NULL,
	"session_id" uuid,
	"session_kind" "session_kind",
	"access_code_id" uuid,
	"run_id" uuid,
	"step_key" varchar(160),
	"call_status" "call_status" NOT NULL,
	"input_tokens" integer,
	"output_tokens" integer,
	"cache_read_tokens" integer,
	"cache_write_tokens" integer,
	"usage_source" "usage_source" NOT NULL,
	"pricing_snapshot" jsonb,
	"estimated_cost_usd" numeric(14, 6),
	"reservation_id" uuid,
	"latency_ms" integer,
	CONSTRAINT "ai_usage_ledger_tokens_chk" CHECK (coalesce("ai_usage_ledger"."input_tokens", 0) >= 0 AND coalesce("ai_usage_ledger"."output_tokens", 0) >= 0),
	CONSTRAINT "ai_usage_ledger_cost_chk" CHECK ("ai_usage_ledger"."estimated_cost_usd" IS NULL OR "ai_usage_ledger"."estimated_cost_usd" >= 0)
);
--> statement-breakpoint
CREATE TABLE "budget_counters" (
	"scope" "budget_scope" NOT NULL,
	"scope_ref" text NOT NULL,
	"period" varchar(10) NOT NULL,
	"limit_usd" numeric(14, 6) NOT NULL,
	"spent_usd" numeric(14, 6) DEFAULT '0' NOT NULL,
	"reserved_usd" numeric(14, 6) DEFAULT '0' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budget_counters_scope_scope_ref_period_pk" PRIMARY KEY("scope","scope_ref","period"),
	CONSTRAINT "budget_counters_non_negative_chk" CHECK ("budget_counters"."limit_usd" >= 0 AND "budget_counters"."spent_usd" >= 0 AND "budget_counters"."reserved_usd" >= 0)
);
--> statement-breakpoint
CREATE TABLE "budget_reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid,
	"counter_keys" jsonb NOT NULL,
	"amount_usd" numeric(14, 6) NOT NULL,
	"status" "reservation_status" DEFAULT 'reserved' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"settled_at" timestamp with time zone,
	"actual_cost_usd" numeric(14, 6),
	"ledger_id" uuid,
	CONSTRAINT "budget_reservations_amount_chk" CHECK ("budget_reservations"."amount_usd" > 0)
);
--> statement-breakpoint
CREATE TABLE "test_executions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scenario_id" varchar(10) NOT NULL,
	"run_id" uuid,
	"sandbox_session_id" uuid,
	"triggered_by" uuid,
	"provider" "ai_provider" NOT NULL,
	"model_id" varchar(120) NOT NULL,
	"status" "test_status" NOT NULL,
	"assertion_results" jsonb NOT NULL,
	"final_answer" text,
	"tools_invoked" text[] DEFAULT '{}'::text[] NOT NULL,
	"iterations" integer DEFAULT 0 NOT NULL,
	"input_tokens" integer,
	"output_tokens" integer,
	"estimated_cost_usd" numeric(14, 6),
	"duration_ms" integer NOT NULL,
	"environment" "app_environment" NOT NULL,
	"git_sha" varchar(40),
	"log_snapshot" jsonb NOT NULL,
	"evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone NOT NULL,
	CONSTRAINT "test_executions_time_chk" CHECK ("test_executions"."finished_at" >= "test_executions"."started_at")
);
--> statement-breakpoint
CREATE TABLE "test_scenarios" (
	"id" varchar(10) PRIMARY KEY NOT NULL,
	"title" varchar(160) NOT NULL,
	"category" "test_category" NOT NULL,
	"prompt" text NOT NULL,
	"initial_conditions" text NOT NULL,
	"setup" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"expected_outcome" text NOT NULL,
	"assertions" jsonb NOT NULL,
	"confirmation_policy" "confirmation_policy" DEFAULT 'none' NOT NULL,
	"limits_override" jsonb,
	"fault_injection" jsonb,
	"definition_hash" char(64) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_logs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_type" "actor_type" NOT NULL,
	"actor_user_id" uuid,
	"session_id" uuid,
	"action" varchar(80) NOT NULL,
	"entity_type" varchar(60),
	"entity_id" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"ip_hash" char(64),
	"request_id" varchar(80)
);
--> statement-breakpoint
ALTER TABLE "access_codes" ADD CONSTRAINT "access_codes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_models" ADD CONSTRAINT "ai_models_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_settings" ADD CONSTRAINT "app_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "demo_sessions" ADD CONSTRAINT "demo_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "demo_sessions" ADD CONSTRAINT "demo_sessions_access_code_id_access_codes_id_fk" FOREIGN KEY ("access_code_id") REFERENCES "public"."access_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_conversations" ADD CONSTRAINT "agent_conversations_session_id_demo_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."demo_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_conversations" ADD CONSTRAINT "agent_conversations_session_user_fk" FOREIGN KEY ("session_id","user_id") REFERENCES "public"."demo_sessions"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_session_id_demo_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."demo_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_conversation_fk" FOREIGN KEY ("session_id","conversation_id") REFERENCES "public"."agent_conversations"("session_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_run_fk" FOREIGN KEY ("session_id","run_id") REFERENCES "public"."agent_runs"("session_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_session_id_demo_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."demo_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_conversation_fk" FOREIGN KEY ("session_id","conversation_id") REFERENCES "public"."agent_conversations"("session_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_session_user_fk" FOREIGN KEY ("session_id","user_id") REFERENCES "public"."demo_sessions"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_steps" ADD CONSTRAINT "agent_steps_session_id_demo_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."demo_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_steps" ADD CONSTRAINT "agent_steps_run_fk" FOREIGN KEY ("session_id","run_id") REFERENCES "public"."agent_runs"("session_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_session_id_demo_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."demo_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_session_id_demo_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."demo_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_inventory_fk" FOREIGN KEY ("session_id","product_id") REFERENCES "public"."inventory"("session_id","product_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_order_fk" FOREIGN KEY ("session_id","order_id") REFERENCES "public"."orders"("session_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_tool_execution_fk" FOREIGN KEY ("session_id","tool_execution_id") REFERENCES "public"."mcp_tool_executions"("session_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_tool_executions" ADD CONSTRAINT "mcp_tool_executions_session_id_demo_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."demo_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_tool_executions" ADD CONSTRAINT "mcp_tool_executions_run_fk" FOREIGN KEY ("session_id","run_id") REFERENCES "public"."agent_runs"("session_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_tool_executions" ADD CONSTRAINT "mcp_tool_executions_confirmation_fk" FOREIGN KEY ("session_id","confirmation_id") REFERENCES "public"."pending_confirmations"("session_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_session_id_demo_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."demo_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_fk" FOREIGN KEY ("session_id","order_id") REFERENCES "public"."orders"("session_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_session_id_demo_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."demo_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_confirmation_fk" FOREIGN KEY ("session_id","confirmation_id") REFERENCES "public"."pending_confirmations"("session_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pending_confirmations" ADD CONSTRAINT "pending_confirmations_session_id_demo_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."demo_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pending_confirmations" ADD CONSTRAINT "pending_confirmations_run_fk" FOREIGN KEY ("session_id","run_id") REFERENCES "public"."agent_runs"("session_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pending_confirmations" ADD CONSTRAINT "pending_confirmations_session_user_fk" FOREIGN KEY ("session_id","user_id") REFERENCES "public"."demo_sessions"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_cost_reconciliations" ADD CONSTRAINT "ai_cost_reconciliations_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_executions" ADD CONSTRAINT "test_executions_scenario_id_test_scenarios_id_fk" FOREIGN KEY ("scenario_id") REFERENCES "public"."test_scenarios"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_executions" ADD CONSTRAINT "test_executions_sandbox_session_id_demo_sessions_id_fk" FOREIGN KEY ("sandbox_session_id") REFERENCES "public"."demo_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test_executions" ADD CONSTRAINT "test_executions_triggered_by_users_id_fk" FOREIGN KEY ("triggered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_models_single_default_uq" ON "ai_models" USING btree ("is_default") WHERE "ai_models"."is_default" = true;--> statement-breakpoint
CREATE INDEX "customers_last_name_trgm_idx" ON "customers" USING gin ("last_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "customers_company_trgm_idx" ON "customers" USING gin ("company_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "demo_sessions_status_expiry_idx" ON "demo_sessions" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "demo_sessions_user_idx" ON "demo_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "products_category_idx" ON "products" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "products_name_trgm_idx" ON "products" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "rate_limit_window_idx" ON "rate_limit_counters" USING btree ("window_start");--> statement-breakpoint
CREATE INDEX "agent_conversations_session_updated_idx" ON "agent_conversations" USING btree ("session_id","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "agent_runs_session_started_idx" ON "agent_runs" USING btree ("session_id","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "agent_runs_active_idx" ON "agent_runs" USING btree ("status","lease_expires_at") WHERE "agent_runs"."status" IN ('running', 'awaiting_confirmation', 'interrupted');--> statement-breakpoint
CREATE INDEX "inventory_session_qty_idx" ON "inventory" USING btree ("session_id","quantity_on_hand");--> statement-breakpoint
CREATE INDEX "inventory_movements_session_product_idx" ON "inventory_movements" USING btree ("session_id","product_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "mcp_tool_executions_session_created_idx" ON "mcp_tool_executions" USING btree ("session_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "mcp_tool_executions_tool_outcome_idx" ON "mcp_tool_executions" USING btree ("tool_name","outcome");--> statement-breakpoint
CREATE INDEX "order_items_product_idx" ON "order_items" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "orders_session_customer_idx" ON "orders" USING btree ("session_id","customer_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "orders_session_status_idx" ON "orders" USING btree ("session_id","status");--> statement-breakpoint
CREATE INDEX "orders_session_created_idx" ON "orders" USING btree ("session_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "pending_confirmations_one_open_per_run_uq" ON "pending_confirmations" USING btree ("run_id") WHERE "pending_confirmations"."status" IN ('pending', 'approved');--> statement-breakpoint
CREATE INDEX "pending_confirmations_session_status_idx" ON "pending_confirmations" USING btree ("session_id","status");--> statement-breakpoint
CREATE INDEX "ai_usage_ledger_occurred_idx" ON "ai_usage_ledger" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "ai_usage_ledger_model_idx" ON "ai_usage_ledger" USING btree ("provider","model_id","occurred_at");--> statement-breakpoint
CREATE INDEX "ai_usage_ledger_run_idx" ON "ai_usage_ledger" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "budget_reservations_open_idx" ON "budget_reservations" USING btree ("expires_at") WHERE "budget_reservations"."status" = 'reserved';--> statement-breakpoint
CREATE INDEX "test_executions_scenario_started_idx" ON "test_executions" USING btree ("scenario_id","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_logs_occurred_idx" ON "audit_logs" USING btree ("occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_logs_session_idx" ON "audit_logs" USING btree ("session_id","occurred_at");--> statement-breakpoint
CREATE INDEX "audit_logs_action_idx" ON "audit_logs" USING btree ("action");