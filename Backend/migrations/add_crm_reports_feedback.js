const { pool } = require('../config/db');
pool.on('error', () => {}); // suppress ECONNRESET on Supabase pooler teardown

const run = async () => {
  console.log('--- CRM Reports & Feedback Migration ---');
  try {
    // ── Reports ────────────────────────────────────────────
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_reports (
        id                      SERIAL PRIMARY KEY,
        client_id               INTEGER NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE,
        trainer_assessment_id   INTEGER REFERENCES crm_assessments(id) ON DELETE SET NULL,
        dietitian_assessment_id INTEGER REFERENCES crm_assessments(id) ON DELETE SET NULL,
        trainer_remarks         TEXT,
        dietitian_remarks       TEXT,
        period_from             DATE,
        period_to               DATE,
        generated_by            INTEGER NOT NULL REFERENCES users(id),
        generated_at            TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    console.log('✅ crm_reports');

    // ── Feedback ───────────────────────────────────────────
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_feedback (
        id                  SERIAL PRIMARY KEY,
        client_id           INTEGER NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE,
        report_id           INTEGER REFERENCES crm_reports(id) ON DELETE SET NULL,
        review_date         DATE NOT NULL DEFAULT CURRENT_DATE,
        satisfaction_rating SMALLINT NOT NULL CHECK (satisfaction_rating BETWEEN 1 AND 5),
        trainer_rating      SMALLINT     CHECK (trainer_rating      BETWEEN 1 AND 5),
        dietitian_rating    SMALLINT     CHECK (dietitian_rating    BETWEEN 1 AND 5),
        suggestions         TEXT,
        complaints          TEXT,
        created_by          INTEGER NOT NULL REFERENCES users(id),
        created_at          TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    console.log('✅ crm_feedback');

    // ── Indexes ────────────────────────────────────────────
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_reports_client  ON crm_reports(client_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_feedback_client ON crm_feedback(client_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_feedback_date   ON crm_feedback(review_date DESC)`);
    console.log('✅ indexes');

    // ── Seed new permissions ───────────────────────────────
    await pool.query(`
      INSERT INTO crm_permissions (key, label, module) VALUES
        ('reports.view',    'View Reports',        'reports'),
        ('reports.create',  'Generate Reports',    'reports'),
        ('feedback.view',   'View Feedback',       'feedback'),
        ('feedback.create', 'Record Feedback',     'feedback')
      ON CONFLICT (key) DO NOTHING;
    `);
    console.log('✅ permissions seeded (reports + feedback)');

    console.log('--- Migration complete ✅ ---');
  } catch (err) {
    console.error('Failed:', err.message);
    process.exit(1);
  } finally {
    pool.end().catch(() => {}).finally(() => process.exit(0));
  }
};

run();
