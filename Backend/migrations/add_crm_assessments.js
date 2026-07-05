const { pool } = require('../config/db');
pool.on('error', () => {}); // suppress ECONNRESET on Supabase pooler teardown

const run = async () => {
  console.log('--- CRM Assessments Migration ---');
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_assessments (
        id              SERIAL PRIMARY KEY,
        client_id       INTEGER NOT NULL REFERENCES crm_clients(id) ON DELETE CASCADE,
        assessment_type VARCHAR(20) NOT NULL CHECK (assessment_type IN ('trainer','dietitian')),
        assessor_id     INTEGER NOT NULL REFERENCES users(id),
        score           NUMERIC(5,2) NOT NULL DEFAULT 0,
        score_breakdown JSONB,
        assessment_date DATE NOT NULL DEFAULT CURRENT_DATE,
        notes           TEXT,
        created_at      TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    console.log('✅ crm_assessments');

    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_trainer_assessments (
        assessment_id     INTEGER PRIMARY KEY REFERENCES crm_assessments(id) ON DELETE CASCADE,
        weight_kg         NUMERIC(5,1),
        height_cm         NUMERIC(5,1),
        bmi               NUMERIC(4,1),
        body_fat_pct      NUMERIC(4,1),
        muscle_mass_kg    NUMERIC(5,1),
        pushups_count     INTEGER,
        squats_count      INTEGER,
        plank_seconds     INTEGER,
        resting_hr        INTEGER,
        endurance_score   INTEGER,
        flexibility_score INTEGER,
        posture_score     INTEGER
      );
    `);
    console.log('✅ crm_trainer_assessments');

    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_dietitian_assessments (
        assessment_id         INTEGER PRIMARY KEY REFERENCES crm_assessments(id) ON DELETE CASCADE,
        weight_kg             NUMERIC(5,1),
        target_weight_kg      NUMERIC(5,1),
        body_fat_pct          NUMERIC(4,1),
        muscle_mass_pct       NUMERIC(4,1),
        meals_per_day         INTEGER,
        water_intake_l        NUMERIC(3,1),
        protein_compliance    INTEGER,
        junk_food_days        INTEGER,
        sugar_craving         INTEGER,
        digestive_issues      BOOLEAN DEFAULT FALSE,
        diet_compliance       INTEGER,
        supplement_compliance INTEGER
      );
    `);
    console.log('✅ crm_dietitian_assessments');

    await pool.query(`CREATE INDEX IF NOT EXISTS idx_asmts_client ON crm_assessments(client_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_asmts_type   ON crm_assessments(assessment_type)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_asmts_date   ON crm_assessments(assessment_date DESC)`);
    console.log('✅ indexes');

    console.log('--- Migration complete ✅ ---');
  } catch (err) {
    console.error('Failed:', err.message);
    process.exit(1);
  } finally {
    pool.end().catch(() => {}).finally(() => process.exit(0));
  }
};

run();
