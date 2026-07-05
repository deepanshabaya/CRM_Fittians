const { pool } = require('../config/db');
pool.on('error', () => {}); // suppress ECONNRESET on Supabase pooler teardown

const run = async () => {
  console.log('--- CRM Expenses + Analytics Migration ---');
  try {

    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_expenses (
        id             SERIAL PRIMARY KEY,
        expense_date   DATE NOT NULL DEFAULT CURRENT_DATE,
        category       VARCHAR(100) NOT NULL,
        description    TEXT,
        amount         NUMERIC(12,2) NOT NULL CHECK (amount > 0),
        expense_month  SMALLINT NOT NULL CHECK (expense_month BETWEEN 1 AND 12),
        expense_year   SMALLINT NOT NULL CHECK (expense_year >= 2020),
        created_by     INTEGER REFERENCES users(id),
        created_at     TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    console.log('✅ crm_expenses');

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_expenses_period ON crm_expenses(expense_year, expense_month);
      CREATE INDEX IF NOT EXISTS idx_expenses_cat    ON crm_expenses(category);
    `);
    console.log('✅ indexes');

    await pool.query(`
      INSERT INTO crm_permissions (key, label, module) VALUES
        ('analytics.view',   'View Analytics & P&L',    'analytics'),
        ('analytics.manage', 'Manage Expenses',          'analytics')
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
