const { pool } = require('../config/db');
pool.on('error', () => {}); // suppress ECONNRESET on Supabase pooler teardown

const run = async () => {
  console.log('--- Society Revenue Sharing Migration ---');
  try {

    // ── Society master ─────────────────────────────────────────────────────────
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_revenue_societies (
        id            SERIAL PRIMARY KEY,
        name          VARCHAR(255) NOT NULL,
        contact_name  VARCHAR(255),
        contact_phone VARCHAR(30),
        address       TEXT,
        fee_model     VARCHAR(20) NOT NULL DEFAULT 'percentage'
                      CHECK (fee_model IN ('fixed','percentage')),
        fixed_amount  NUMERIC(12,2),
        percentage    NUMERIC(5,2),
        gst_rate      NUMERIC(5,2) NOT NULL DEFAULT 5.00,
        notes         TEXT,
        is_active     BOOLEAN NOT NULL DEFAULT TRUE,
        created_at    TIMESTAMP NOT NULL DEFAULT NOW(),
        created_by    INTEGER REFERENCES users(id)
      );
    `);
    console.log('✅ crm_revenue_societies');

    // ── Link crm_clients → revenue society ────────────────────────────────────
    await pool.query(`
      ALTER TABLE crm_clients
        ADD COLUMN IF NOT EXISTS revenue_society_id INTEGER
          REFERENCES crm_revenue_societies(id) ON DELETE SET NULL;
    `);
    console.log('✅ crm_clients.revenue_society_id added');

    // ── Individual payment records ─────────────────────────────────────────────
    // gst_amount = ROUND(amount_paid * gst_rate / (100 + gst_rate), 2)  ← GST-inclusive formula
    // net_amount = amount_paid - gst_amount
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_client_payments (
        id            SERIAL PRIMARY KEY,
        client_id     INTEGER NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE,
        payment_date  DATE NOT NULL DEFAULT CURRENT_DATE,
        amount_paid   NUMERIC(12,2) NOT NULL CHECK (amount_paid > 0),
        gst_rate      NUMERIC(5,2) NOT NULL DEFAULT 5.00,
        gst_amount    NUMERIC(12,2) NOT NULL,
        net_amount    NUMERIC(12,2) NOT NULL,
        period_month  SMALLINT NOT NULL CHECK (period_month BETWEEN 1 AND 12),
        period_year   SMALLINT NOT NULL CHECK (period_year >= 2020),
        invoice_ref   VARCHAR(100),
        notes         TEXT,
        created_by    INTEGER REFERENCES users(id),
        created_at    TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    console.log('✅ crm_client_payments');

    // ── Monthly payout snapshots ───────────────────────────────────────────────
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_society_payouts (
        id                   SERIAL PRIMARY KEY,
        society_id           INTEGER NOT NULL REFERENCES crm_revenue_societies(id) ON DELETE CASCADE,
        payout_month         SMALLINT NOT NULL,
        payout_year          SMALLINT NOT NULL,
        client_count         INTEGER NOT NULL DEFAULT 0,
        total_billed         NUMERIC(12,2) NOT NULL DEFAULT 0,
        total_gst            NUMERIC(12,2) NOT NULL DEFAULT 0,
        net_revenue          NUMERIC(12,2) NOT NULL DEFAULT 0,
        payout_amount        NUMERIC(12,2) NOT NULL DEFAULT 0,
        fee_model_snapshot   VARCHAR(20) NOT NULL,
        rate_snapshot        NUMERIC(12,2) NOT NULL,
        status               VARCHAR(20) NOT NULL DEFAULT 'pending'
                             CHECK (status IN ('pending','paid','cancelled')),
        paid_at              TIMESTAMP,
        paid_by              INTEGER REFERENCES users(id),
        notes                TEXT,
        generated_by         INTEGER NOT NULL REFERENCES users(id),
        generated_at         TIMESTAMP NOT NULL DEFAULT NOW(),
        UNIQUE (society_id, payout_month, payout_year)
      );
    `);
    console.log('✅ crm_society_payouts');

    // ── Indexes ────────────────────────────────────────────────────────────────
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_crm_client_payments_client   ON crm_client_payments(client_id);
      CREATE INDEX IF NOT EXISTS idx_crm_client_payments_period   ON crm_client_payments(period_year, period_month);
      CREATE INDEX IF NOT EXISTS idx_crm_society_payouts_society  ON crm_society_payouts(society_id);
      CREATE INDEX IF NOT EXISTS idx_crm_society_payouts_period   ON crm_society_payouts(payout_year, payout_month);
    `);
    console.log('✅ indexes');

    // ── Permissions ────────────────────────────────────────────────────────────
    await pool.query(`
      INSERT INTO crm_permissions (key, label, module) VALUES
        ('society_revenue.view',   'View Society Revenue',   'society_revenue'),
        ('society_revenue.manage', 'Manage Society Revenue', 'society_revenue')
      ON CONFLICT (key) DO NOTHING;
    `);
    console.log('✅ permissions seeded');

    console.log('--- Migration complete ✅ ---');
  } catch (err) {
    console.error('Failed:', err.message);
    process.exit(1);
  } finally {
    pool.end().catch(() => {}).finally(() => process.exit(0));
  }
};

run();
