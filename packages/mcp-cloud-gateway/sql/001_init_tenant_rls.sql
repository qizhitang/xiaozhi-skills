-- packages/mcp-cloud-gateway/sql/001_init_tenant_rls.sql
-- 小智伴学 v3.0 远程托管 MCP 云网关多租户存储结构与强制行级安全隔离（PostgreSQL 15+）

CREATE TABLE IF NOT EXISTS tenant_entitlements (
  tenant_id        TEXT PRIMARY KEY,
  plan_code        TEXT NOT NULL CHECK (plan_code IN ('open_free', 'pro_family', 'pro_teacher', 'org_enterprise')),
  tier_level       SMALLINT NOT NULL DEFAULT 1,
  enabled_features JSONB NOT NULL DEFAULT '[]'::jsonb,
  authorized_packs JSONB NOT NULL DEFAULT '[]'::jsonb,
  expires_at       TIMESTAMPTZ NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_dna_profiles (
  tenant_id   TEXT NOT NULL,
  student_id  TEXT NOT NULL,
  profile_doc JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, student_id)
);

CREATE TABLE IF NOT EXISTS student_error_cards (
  tenant_id        TEXT NOT NULL,
  student_id       TEXT NOT NULL,
  error_id         TEXT NOT NULL,
  subject          TEXT NOT NULL,
  kp               TEXT NOT NULL,
  weakness_status  TEXT NOT NULL,
  next_review_date DATE NOT NULL,
  card_doc         JSONB NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, student_id, error_id)
);

CREATE INDEX IF NOT EXISTS idx_error_cards_due
  ON student_error_cards (tenant_id, student_id, next_review_date);

CREATE TABLE IF NOT EXISTS teacher_workspaces (
  tenant_id     TEXT NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('class-teaching', 'solo-teacher')),
  workspace_id  TEXT NOT NULL,
  workspace_doc JSONB NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, kind, workspace_id)
);

CREATE TABLE IF NOT EXISTS audit_events (
  event_id    BIGSERIAL PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  actor_skill TEXT NOT NULL,
  event_type  TEXT NOT NULL,
  payload     JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 开启并强制执行 PostgreSQL 行级安全（RLS），杜绝跨家庭/跨机构租户数据串读
ALTER TABLE student_dna_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_dna_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_dna ON student_dna_profiles
  USING (tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

ALTER TABLE student_error_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_error_cards FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_errors ON student_error_cards
  USING (tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

ALTER TABLE teacher_workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE teacher_workspaces FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_workspaces ON teacher_workspaces
  USING (tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_audit ON audit_events
  USING (tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));
