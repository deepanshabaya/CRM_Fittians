const { pool } = require('../config/db');
pool.on('error', () => {}); // suppress ECONNRESET on Supabase pooler teardown

const migrate = async () => {
  console.log('--- CRM Foundation Migration ---');
  try {

    // Sequence for FIT-XXXXXX auto IDs
    await pool.query(`
      CREATE SEQUENCE IF NOT EXISTS crm_client_seq START 1 INCREMENT 1;
    `);
    console.log('✅ crm_client_seq created');

    // CRM clients table — separate from app "customers" table.
    // Covers prospects, leads, and active members tracked in the CRM.
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_clients (
        id            SERIAL PRIMARY KEY,
        client_uid    TEXT UNIQUE NOT NULL
                      DEFAULT 'FIT-' || LPAD(nextval('crm_client_seq')::TEXT, 6, '0'),

        -- Identity
        full_name     VARCHAR(255) NOT NULL,
        phone         VARCHAR(30),
        email         VARCHAR(255),
        address       TEXT,
        gstin         VARCHAR(30),

        -- Assignment
        apartment     VARCHAR(255),
        society       VARCHAR(255),
        trainer_id    INTEGER REFERENCES trainers(id) ON DELETE SET NULL,

        -- Status
        status        VARCHAR(20) NOT NULL DEFAULT 'active'
                      CHECK (status IN ('active', 'inactive')),
        inactive_date DATE,
        inactive_reason TEXT,

        -- Membership
        membership_start  DATE,
        membership_end    DATE,
        plan              VARCHAR(100),
        notes             TEXT,

        -- Audit
        created_at    TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at    TIMESTAMP NOT NULL DEFAULT NOW(),
        created_by    INTEGER REFERENCES users(id) ON DELETE SET NULL
      );
    `);
    console.log('✅ crm_clients table created');

    // Auto-update updated_at on every row update
    await pool.query(`
      CREATE OR REPLACE FUNCTION crm_set_updated_at()
      RETURNS TRIGGER LANGUAGE plpgsql AS $$
      BEGIN
        NEW.updated_at = NOW();
        RETURN NEW;
      END;
      $$;
    `);

    await pool.query(`
      DROP TRIGGER IF EXISTS crm_clients_updated_at ON crm_clients;
      CREATE TRIGGER crm_clients_updated_at
        BEFORE UPDATE ON crm_clients
        FOR EACH ROW EXECUTE PROCEDURE crm_set_updated_at();
    `);
    console.log('✅ updated_at trigger attached');

    // Useful indexes
    await pool.query(`
      CREATE INDEX IF NOT EXISTS crm_clients_status_idx    ON crm_clients (status);
      CREATE INDEX IF NOT EXISTS crm_clients_society_idx   ON crm_clients (society);
      CREATE INDEX IF NOT EXISTS crm_clients_trainer_idx   ON crm_clients (trainer_id);
      CREATE INDEX IF NOT EXISTS crm_clients_created_idx   ON crm_clients (created_at DESC);
    `);
    console.log('✅ indexes created');

    console.log('--- CRM Migration Complete ✅ ---');
  } catch (err) {
    console.error('Migration failed:', err.message);
    process.exit(1);
  } finally {
    pool.end().catch(() => {}).finally(() => process.exit(0));
  }
};

migrate();
