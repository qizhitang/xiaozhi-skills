// packages/mcp-cloud-gateway/src/repositories.mjs
// IProfileRepository 双驱动存储抽象：本地 LocalJsonlRepository 与云端多租户 PostgresTenantRepository (RLS 物理隔离)
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";

export class LocalJsonlRepository {
  constructor(baseDir) {
    this.baseDir = baseDir;
    mkdirSync(baseDir, { recursive: true });
  }

  _tenantDir(tenantId) {
    const safeTenant = String(tenantId || "local").replace(/[^a-zA-Z0-9_-]/g, "_");
    const d = join(this.baseDir, safeTenant);
    mkdirSync(d, { recursive: true });
    return d;
  }

  async getProfile(tenantId, studentId) {
    const p = join(this._tenantDir(tenantId), `${studentId}.profile.json`);
    return existsSync(p) ? JSON.parse(readFileSync(p, "utf-8")) : null;
  }

  async saveProfile(tenantId, studentId, profile, auditEvent) {
    const dir = this._tenantDir(tenantId);
    writeFileSync(join(dir, `${studentId}.profile.json`), JSON.stringify(profile, null, 2) + "\n", "utf-8");
    appendFileSync(
      join(dir, `${studentId}.events.jsonl`),
      JSON.stringify({ ts: new Date().toISOString(), tenantId, studentId, ...auditEvent }) + "\n",
      "utf-8"
    );
    return { persisted: true, driver: "local-jsonl" };
  }
}

/**
 * 云端多租户 PostgreSQL JSONB 驱动（强制在同一事务内注入 SET LOCAL app.tenant_id 以激活 Row-Level Security）
 * 接收标准 pg Pool/Client 兼容接口 { connect(): Promise<{ query(sql, params), release() }> }
 */
export class PostgresTenantRepository {
  constructor(pgPool) {
    if (!pgPool || typeof pgPool.connect !== "function") {
      throw new Error("PostgresTenantRepository 需要提供具备 connect() 方法的数据库连接池");
    }
    this.pool = pgPool;
  }

  static getRlsMigrationSql() {
    return `
CREATE TABLE IF NOT EXISTS xiaozhi_dna_profiles (
  tenant_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  profile JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, student_id)
);
ALTER TABLE xiaozhi_dna_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE xiaozhi_dna_profiles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON xiaozhi_dna_profiles;
CREATE POLICY tenant_isolation_policy ON xiaozhi_dna_profiles
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
`.trim();
  }

  async _withTenantTx(tenantId, fn) {
    if (!tenantId) throw new Error("E_TENANT_REQUIRED: 云端多租户事务必须指定 tenantId");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [String(tenantId)]);
      const out = await fn(client);
      await client.query("COMMIT");
      return out;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async getProfile(tenantId, studentId) {
    return this._withTenantTx(tenantId, async (client) => {
      const res = await client.query(
        "SELECT profile FROM xiaozhi_dna_profiles WHERE tenant_id = $1 AND student_id = $2",
        [tenantId, studentId]
      );
      return res.rows?.[0]?.profile ?? null;
    });
  }

  async saveProfile(tenantId, studentId, profile, auditEvent = {}) {
    return this._withTenantTx(tenantId, async (client) => {
      await client.query(
        `INSERT INTO xiaozhi_dna_profiles (tenant_id, student_id, profile, updated_at)
         VALUES ($1, $2, $3::jsonb, NOW())
         ON CONFLICT (tenant_id, student_id) DO UPDATE SET profile = EXCLUDED.profile, updated_at = NOW()`,
        [tenantId, studentId, JSON.stringify(profile)]
      );
      return { persisted: true, driver: "postgres-rls", auditAction: auditEvent.action || "upsert" };
    });
  }
}
