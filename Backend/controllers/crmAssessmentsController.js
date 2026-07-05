const { query } = require('../config/db');
const { calculateTrainerScore, calculateDietitianScore } = require('../utils/assessmentScore');

// ── GET /api/crm/assessments ──────────────────────────────────────────────────
const listAssessments = async (req, res, next) => {
  try {
    const { client_id, type, limit = 100, offset = 0 } = req.query;
    const conditions = [];
    const params = [];

    if (client_id) { params.push(client_id); conditions.push(`a.client_id = $${params.length}`); }
    if (type)      { params.push(type);      conditions.push(`a.assessment_type = $${params.length}`); }

    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    params.push(+limit, +offset);

    const rows = await query(`
      SELECT
        a.id, a.assessment_type, a.score, a.assessment_date,
        c.client_uid, c.full_name AS client_name,
        u.name AS assessor_name
      FROM  crm_assessments a
      JOIN  crm_clients c ON c.id = a.client_id
      JOIN  users       u ON u.id = a.assessor_id
      ${where}
      ORDER BY a.assessment_date DESC, a.id DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `, params);

    const countRows = await query(
      `SELECT COUNT(*) FROM crm_assessments a ${where}`,
      conditions.length ? params.slice(0, -2) : []
    );

    res.json({ assessments: rows.rows, total: parseInt(countRows.rows[0].count) });
  } catch (err) { next(err); }
};

// ── GET /api/crm/assessments/:id ─────────────────────────────────────────────
const getAssessment = async (req, res, next) => {
  try {
    const { id } = req.params;

    const base = await query(`
      SELECT a.*, c.client_uid, c.full_name AS client_name, c.phone AS client_phone,
             u.name AS assessor_name
      FROM  crm_assessments a
      JOIN  crm_clients c ON c.id = a.client_id
      JOIN  users       u ON u.id = a.assessor_id
      WHERE a.id = $1
    `, [id]);

    if (!base.rows.length) return res.status(404).json({ message: 'Assessment not found' });

    const assessment = base.rows[0];

    const detailTable = assessment.assessment_type === 'trainer'
      ? 'crm_trainer_assessments'
      : 'crm_dietitian_assessments';

    const detail = await query(`SELECT * FROM ${detailTable} WHERE assessment_id = $1`, [id]);
    assessment.detail = detail.rows[0] || {};

    // Previous assessment of same type for this client (for comparison)
    const prev = await query(`
      SELECT id, score, assessment_date FROM crm_assessments
      WHERE  client_id = $1 AND assessment_type = $2 AND id < $3
      ORDER  BY assessment_date DESC, id DESC
      LIMIT  1
    `, [assessment.client_id, assessment.assessment_type, id]);
    assessment.previous = prev.rows[0] || null;

    res.json({ assessment });
  } catch (err) { next(err); }
};

// ── POST /api/crm/assessments ─────────────────────────────────────────────────
const createAssessment = async (req, res, next) => {
  try {
    const { client_id, assessment_type, assessment_date, notes, ...fields } = req.body;

    if (!client_id || !assessment_type) {
      return res.status(400).json({ message: 'client_id and assessment_type are required' });
    }
    if (!['trainer', 'dietitian'].includes(assessment_type)) {
      return res.status(400).json({ message: 'assessment_type must be trainer or dietitian' });
    }

    const scoreResult = assessment_type === 'trainer'
      ? calculateTrainerScore(fields)
      : calculateDietitianScore(fields);

    const main = await query(`
      INSERT INTO crm_assessments
        (client_id, assessment_type, assessor_id, score, score_breakdown, assessment_date, notes)
      VALUES ($1,$2,$3,$4,$5,$6,$7)
      RETURNING id
    `, [
      client_id,
      assessment_type,
      req.user.id,
      scoreResult.score,
      JSON.stringify({ fields: scoreResult.breakdown, categories: scoreResult.categories }),
      assessment_date || new Date().toISOString().slice(0, 10),
      notes || null,
    ]);

    const aid = main.rows[0].id;

    if (assessment_type === 'trainer') {
      await query(`
        INSERT INTO crm_trainer_assessments
          (assessment_id, weight_kg, height_cm, bmi, body_fat_pct, muscle_mass_kg,
           pushups_count, squats_count, plank_seconds, resting_hr,
           endurance_score, flexibility_score, posture_score)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      `, [
        aid,
        fields.weight_kg        || null,
        fields.height_cm        || null,
        fields.bmi              || null,
        fields.body_fat_pct     || null,
        fields.muscle_mass_kg   || null,
        fields.pushups_count    || null,
        fields.squats_count     || null,
        fields.plank_seconds    || null,
        fields.resting_hr       || null,
        fields.endurance_score  || null,
        fields.flexibility_score|| null,
        fields.posture_score    || null,
      ]);
    } else {
      await query(`
        INSERT INTO crm_dietitian_assessments
          (assessment_id, weight_kg, target_weight_kg, body_fat_pct, muscle_mass_pct,
           meals_per_day, water_intake_l, protein_compliance, junk_food_days,
           sugar_craving, digestive_issues, diet_compliance, supplement_compliance)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      `, [
        aid,
        fields.weight_kg             || null,
        fields.target_weight_kg      || null,
        fields.body_fat_pct          || null,
        fields.muscle_mass_pct       || null,
        fields.meals_per_day         || null,
        fields.water_intake_l        || null,
        fields.protein_compliance    || null,
        fields.junk_food_days != null && fields.junk_food_days !== '' ? +fields.junk_food_days : null,
        fields.sugar_craving         || null,
        fields.digestive_issues === true || fields.digestive_issues === 'true' || fields.digestive_issues === 1,
        fields.diet_compliance       || null,
        fields.supplement_compliance || null,
      ]);
    }

    res.status(201).json({
      assessment_id: aid,
      score:         scoreResult.score,
      categories:    scoreResult.categories,
    });
  } catch (err) { next(err); }
};

// ── DELETE /api/crm/assessments/:id ──────────────────────────────────────────
const deleteAssessment = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await query('DELETE FROM crm_assessments WHERE id = $1 RETURNING id', [id]);
    if (!result.rows.length) return res.status(404).json({ message: 'Assessment not found' });
    res.json({ message: 'Assessment deleted' });
  } catch (err) { next(err); }
};

// ── GET /api/crm/assessments/clients-for-picker ───────────────────────────────
// Lightweight client list for the assessment form dropdown.
const clientsForPicker = async (req, res, next) => {
  try {
    const result = await query(
      `SELECT id, client_uid, full_name, phone FROM crm_clients WHERE status = 'active' ORDER BY full_name`
    );
    res.json({ clients: result.rows });
  } catch (err) { next(err); }
};

module.exports = { listAssessments, getAssessment, createAssessment, deleteAssessment, clientsForPicker };
