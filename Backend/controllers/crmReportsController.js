const { query } = require('../config/db');

// ── GET /api/crm/reports ──────────────────────────────────────────────────────
// Filters: client_id, date_from, date_to, society_id, trainer_id, plan,
//          assessment_type ('trainer'|'dietitian'|'both'), limit, offset
const listReports = async (req, res, next) => {
  try {
    const {
      client_id, date_from, date_to,
      society_id, trainer_id, plan, assessment_type,
      limit = 50, offset = 0,
    } = req.query;

    const conditions = [];
    const params = [];

    if (client_id)   { params.push(+client_id);     conditions.push(`r.client_id = $${params.length}`); }
    if (date_from)   { params.push(date_from);       conditions.push(`r.generated_at >= $${params.length}::date`); }
    if (date_to)     { params.push(date_to);         conditions.push(`r.generated_at <  ($${params.length}::date + interval '1 day')`); }
    if (society_id)  { params.push(+society_id);     conditions.push(`c.revenue_society_id = $${params.length}`); }
    if (trainer_id)  { params.push(+trainer_id);     conditions.push(`c.trainer_id = $${params.length}`); }
    if (plan)        { params.push(plan);             conditions.push(`c.plan = $${params.length}`); }
    if (assessment_type === 'trainer')   conditions.push('r.trainer_assessment_id IS NOT NULL');
    if (assessment_type === 'dietitian') conditions.push('r.dietitian_assessment_id IS NOT NULL');
    if (assessment_type === 'both')      conditions.push('r.trainer_assessment_id IS NOT NULL AND r.dietitian_assessment_id IS NOT NULL');

    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const filterParams = [...params];
    params.push(+limit, +offset);

    const rows = await query(`
      SELECT
        r.id, r.period_from, r.period_to, r.generated_at,
        c.client_uid, c.full_name AS client_name, c.plan,
        c.trainer_id,
        u.name  AS generated_by_name,
        ta_a.score  AS trainer_score,
        da_a.score  AS dietitian_score,
        r.trainer_assessment_id,
        r.dietitian_assessment_id,
        rs.name AS society_name,
        t_u.name AS trainer_name
      FROM  crm_reports r
      JOIN  crm_clients c   ON c.id = r.client_id
      JOIN  users       u   ON u.id = r.generated_by
      LEFT  JOIN crm_assessments        ta_a ON ta_a.id = r.trainer_assessment_id
      LEFT  JOIN crm_assessments        da_a ON da_a.id = r.dietitian_assessment_id
      LEFT  JOIN crm_revenue_societies  rs   ON rs.id = c.revenue_society_id
      LEFT  JOIN trainers  tr  ON tr.id = c.trainer_id
      LEFT  JOIN users     t_u ON t_u.id = tr.user_id
      ${where}
      ORDER BY r.generated_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `, params);

    const countRows = await query(
      `SELECT COUNT(*) FROM crm_reports r
       JOIN crm_clients c ON c.id = r.client_id
       ${where}`,
      filterParams
    );

    res.json({ reports: rows.rows, total: parseInt(countRows.rows[0].count) });
  } catch (err) { next(err); }
};

// ── GET /api/crm/reports/:id/data  (full payload for PDF generation) ──────────
const getReportData = async (req, res, next) => {
  try {
    const { id } = req.params;

    const rpt = await query(`
      SELECT r.*, c.client_uid, c.full_name AS client_name, c.phone AS client_phone,
             u.name AS generated_by_name
      FROM  crm_reports r
      JOIN  crm_clients c ON c.id = r.client_id
      JOIN  users       u ON u.id = r.generated_by
      WHERE r.id = $1
    `, [id]);

    if (!rpt.rows.length) return res.status(404).json({ message: 'Report not found' });
    const report = rpt.rows[0];

    // Trainer assessment + detail
    let trainerAssessment = null;
    if (report.trainer_assessment_id) {
      const ta = await query(`
        SELECT a.id, a.score, a.score_breakdown, a.assessment_date,
               u.name AS assessor_name,
               t.weight_kg, t.height_cm, t.bmi, t.body_fat_pct, t.muscle_mass_kg,
               t.pushups_count, t.squats_count, t.plank_seconds, t.resting_hr,
               t.endurance_score, t.flexibility_score, t.posture_score
        FROM  crm_assessments a
        JOIN  crm_trainer_assessments t ON t.assessment_id = a.id
        JOIN  users u ON u.id = a.assessor_id
        WHERE a.id = $1
      `, [report.trainer_assessment_id]);
      trainerAssessment = ta.rows[0] || null;
    }

    // Dietitian assessment + detail
    let dietitianAssessment = null;
    if (report.dietitian_assessment_id) {
      const da = await query(`
        SELECT a.id, a.score, a.score_breakdown, a.assessment_date,
               u.name AS assessor_name,
               d.weight_kg, d.target_weight_kg, d.body_fat_pct, d.muscle_mass_pct,
               d.meals_per_day, d.water_intake_l, d.protein_compliance,
               d.junk_food_days, d.sugar_craving, d.digestive_issues,
               d.diet_compliance, d.supplement_compliance
        FROM  crm_assessments a
        JOIN  crm_dietitian_assessments d ON d.assessment_id = a.id
        JOIN  users u ON u.id = a.assessor_id
        WHERE a.id = $1
      `, [report.dietitian_assessment_id]);
      dietitianAssessment = da.rows[0] || null;
    }

    // Score history for chart (last 12 assessments of this client)
    const history = await query(`
      SELECT assessment_type, score::float, assessment_date
      FROM  crm_assessments
      WHERE client_id = $1
      ORDER BY assessment_date ASC, id ASC
      LIMIT 12
    `, [report.client_id]);

    res.json({ report, trainer_assessment: trainerAssessment, dietitian_assessment: dietitianAssessment, history: history.rows });
  } catch (err) { next(err); }
};

// ── POST /api/crm/reports ─────────────────────────────────────────────────────
const createReport = async (req, res, next) => {
  try {
    const {
      client_id, trainer_assessment_id, dietitian_assessment_id,
      trainer_remarks, dietitian_remarks, period_from, period_to,
    } = req.body;

    if (!client_id) return res.status(400).json({ message: 'client_id is required' });
    if (!trainer_assessment_id && !dietitian_assessment_id) {
      return res.status(400).json({ message: 'At least one assessment must be selected' });
    }

    const result = await query(`
      INSERT INTO crm_reports
        (client_id, trainer_assessment_id, dietitian_assessment_id,
         trainer_remarks, dietitian_remarks, period_from, period_to, generated_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      RETURNING id, generated_at
    `, [
      client_id,
      trainer_assessment_id  || null,
      dietitian_assessment_id || null,
      trainer_remarks  || null,
      dietitian_remarks || null,
      period_from || null,
      period_to   || null,
      req.user.id,
    ]);

    res.status(201).json({ report_id: result.rows[0].id, generated_at: result.rows[0].generated_at });
  } catch (err) { next(err); }
};

// ── DELETE /api/crm/reports/:id ───────────────────────────────────────────────
const deleteReport = async (req, res, next) => {
  try {
    const { id } = req.params;
    await query('DELETE FROM crm_reports WHERE id = $1', [id]);
    res.json({ message: 'Report deleted' });
  } catch (err) { next(err); }
};

module.exports = { listReports, getReportData, createReport, deleteReport };
