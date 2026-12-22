-- Guards of the API access (work package 7.2, plan/04-sicherheit.md §10).
-- A token is what it was created as: its hash, owner, workspace, name, scopes and expiry never
-- change; only "last used" moves on, and a revocation is final. No token, webhook or delivery is
-- ever deleted. A delivery that succeeded or failed stays as it is; what is sent never changes.
-- SQLSTATE BJ001 = "this data cannot be changed" (see 0002_kernel_guards).

CREATE FUNCTION billjack_api_tokens_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  movable constant text[] := ARRAY['last_used_at', 'revoked_at', 'revoked_by', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'api_tokens: a token is revoked, never deleted' USING ERRCODE = 'BJ001';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - movable) IS DISTINCT FROM (to_jsonb(OLD) - movable) THEN
      RAISE EXCEPTION 'api_tokens: a token cannot change, only be revoked' USING ERRCODE = 'BJ001';
    END IF;
    IF OLD.revoked_at IS NOT NULL AND (NEW.revoked_at IS DISTINCT FROM OLD.revoked_at
        OR NEW.revoked_by IS DISTINCT FROM OLD.revoked_by) THEN
      RAISE EXCEPTION 'api_tokens: a revocation is final' USING ERRCODE = 'BJ001';
    END IF;
    RETURN NEW;
  END IF;

  -- INSERT: a new token is unused and not revoked, and its user is a member of the workspace
  -- (workspace_members carries no row-level security; the kernel's sign-in checks it again on
  -- every request).
  IF NEW.revoked_at IS NOT NULL OR NEW.revoked_by IS NOT NULL OR NEW.last_used_at IS NOT NULL THEN
    RAISE EXCEPTION 'api_tokens: a token starts unused and active' USING ERRCODE = 'BJ001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM workspace_members
                 WHERE workspace_id = NEW.workspace_id AND user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'api_tokens: the user is not a member of this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER api_tokens_guard BEFORE INSERT OR UPDATE OR DELETE ON "api_tokens"
  FOR EACH ROW EXECUTE FUNCTION billjack_api_tokens_guard();
--> statement-breakpoint
CREATE TRIGGER api_tokens_no_truncate BEFORE TRUNCATE ON "api_tokens"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint

CREATE FUNCTION billjack_webhooks_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'webhooks: a webhook is marked deleted, never removed' USING ERRCODE = 'BJ001';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
        OR NEW.created_by IS DISTINCT FROM OLD.created_by
        OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'webhooks: id, workspace and creator cannot change' USING ERRCODE = 'BJ001';
    END IF;
    IF OLD.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'webhooks: a deleted webhook cannot change' USING ERRCODE = 'BJ001';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'webhooks: a new webhook cannot be deleted already' USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER webhooks_guard BEFORE INSERT OR UPDATE OR DELETE ON "webhooks"
  FOR EACH ROW EXECUTE FUNCTION billjack_webhooks_guard();
--> statement-breakpoint
CREATE TRIGGER webhooks_no_truncate BEFORE TRUNCATE ON "webhooks"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
--> statement-breakpoint

CREATE FUNCTION billjack_webhook_deliveries_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  movable constant text[] := ARRAY['status', 'attempts', 'response_status', 'failure_kind',
                                   'next_attempt_at', 'last_attempt_at', 'delivered_at',
                                   'updated_at'];
  other record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'webhook_deliveries: a delivery is kept, never deleted'
      USING ERRCODE = 'BJ001';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status <> 'pending' THEN
      RAISE EXCEPTION 'webhook_deliveries: a finished delivery cannot change'
        USING ERRCODE = 'BJ001';
    END IF;
    IF (to_jsonb(NEW) - movable) IS DISTINCT FROM (to_jsonb(OLD) - movable) THEN
      RAISE EXCEPTION 'webhook_deliveries: what is sent cannot change' USING ERRCODE = 'BJ001';
    END IF;
    IF NEW.attempts < OLD.attempts THEN
      RAISE EXCEPTION 'webhook_deliveries: attempts only count up' USING ERRCODE = 'BJ001';
    END IF;
    RETURN NEW;
  END IF;

  -- INSERT: a delivery starts pending and untried, for a webhook of the same workspace. The
  -- lookup runs with the caller's rights, so a webhook of another workspace is not found.
  IF NEW.status <> 'pending' OR NEW.attempts <> 0 OR NEW.failure_kind IS NOT NULL THEN
    RAISE EXCEPTION 'webhook_deliveries: a delivery starts pending and untried'
      USING ERRCODE = 'BJ001';
  END IF;
  SELECT workspace_id INTO other FROM webhooks WHERE id = NEW.webhook_id;
  IF NOT FOUND OR other.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
    RAISE EXCEPTION 'webhook_deliveries: the webhook does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER webhook_deliveries_guard BEFORE INSERT OR UPDATE OR DELETE ON "webhook_deliveries"
  FOR EACH ROW EXECUTE FUNCTION billjack_webhook_deliveries_guard();
--> statement-breakpoint
CREATE TRIGGER webhook_deliveries_no_truncate BEFORE TRUNCATE ON "webhook_deliveries"
  FOR EACH STATEMENT EXECUTE FUNCTION billjack_forbid_change();
