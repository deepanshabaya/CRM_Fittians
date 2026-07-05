const { query } = require('../config/db');

// ── GET /api/crm/feedback ─────────────────────────────────────────────────────
const listFeedback = async (req, res, next) => {
  try {
    const { client_id, limit = 50, offset = 0 } = req.query;
    const conditions = [];
    const params = [];

    if (client_id) { params.push(client_id); conditions.push(`f.client_id = $${params.length}`); }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    params.push(+limit, +offset);

    const rows = await query(`
      SELECT
        f.id, f.review_date, f.satisfaction_rating, f.trainer_rating, f.dietitian_rating,
        f.suggestions, f.complaints, f.created_at, f.report_id,
        c.client_uid, c.full_name AS client_name,
        u.name AS created_by_name
      FROM  crm_feedback f
      JOIN  crm_clients c ON c.id = f.client_id
      JOIN  users       u ON u.id = f.created_by
      ${where}
      ORDER BY f.review_date DESC, f.id DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `, params);

    res.json({ feedback: rows.rows });
  } catch (err) { next(err); }
};

// ── GET /api/crm/feedback/stats ───────────────────────────────────────────────
const getFeedbackStats = async (req, res, next) => {
  try {
    const agg = await query(`
      SELECT
        COUNT(*)::int                                     AS total,
        ROUND(AVG(satisfaction_rating)::numeric, 1)      AS avg_satisfaction,
        ROUND(AVG(trainer_rating)::numeric, 1)           AS avg_trainer,
        ROUND(AVG(dietitian_rating)::numeric, 1)         AS avg_dietitian,
        COUNT(CASE WHEN satisfaction_rating = 5 THEN 1 END)::int AS star5,
        COUNT(CASE WHEN satisfaction_rating = 4 THEN 1 END)::int AS star4,
        COUNT(CASE WHEN satisfaction_rating = 3 THEN 1 END)::int AS star3,
        COUNT(CASE WHEN satisfaction_rating = 2 THEN 1 END)::int AS star2,
        COUNT(CASE WHEN satisfaction_rating = 1 THEN 1 END)::int AS star1
      FROM crm_feedback
    `);

    // Monthly trend (last 6 months)
    const trend = await query(`
      SELECT
        TO_CHAR(review_date, 'Mon YY') AS month,
        COUNT(*)::int                   AS count,
        ROUND(AVG(satisfaction_rating)::numeric, 1) AS avg_rating
      FROM  crm_feedback
      WHERE review_date >= CURRENT_DATE - INTERVAL '6 months'
      GROUP BY TO_CHAR(review_date, 'Mon YY'), DATE_TRUNC('month', review_date)
      ORDER BY DATE_TRUNC('month', review_date)
    `);

    res.json({ stats: agg.rows[0], trend: trend.rows });
  } catch (err) { next(err); }
};

// ── POST /api/crm/feedback ────────────────────────────────────────────────────
const createFeedback = async (req, res, next) => {
  try {
    const {
      client_id, report_id, review_date,
      satisfaction_rating, trainer_rating, dietitian_rating,
      suggestions, complaints,
    } = req.body;

    if (!client_id)           return res.status(400).json({ message: 'client_id is required' });
    if (!satisfaction_rating) return res.status(400).json({ message: 'satisfaction_rating is required' });

    const result = await query(`
      INSERT INTO crm_feedback
        (client_id, report_id, review_date, satisfaction_rating,
         trainer_rating, dietitian_rating, suggestions, complaints, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      RETURNING id
    `, [
      client_id,
      report_id           || null,
      review_date         || new Date().toISOString().slice(0, 10),
      +satisfaction_rating,
      trainer_rating   ? +trainer_rating   : null,
      dietitian_rating ? +dietitian_rating : null,
      suggestions || null,
      complaints  || null,
      req.user.id,
    ]);

    res.status(201).json({ feedback_id: result.rows[0].id });
  } catch (err) { next(err); }
};

// ── DELETE /api/crm/feedback/:id ──────────────────────────────────────────────
const deleteFeedback = async (req, res, next) => {
  try {
    const { id } = req.params;
    await query('DELETE FROM crm_feedback WHERE id = $1', [id]);
    res.json({ message: 'Feedback deleted' });
  } catch (err) { next(err); }
};

module.exports = { listFeedback, getFeedbackStats, createFeedback, deleteFeedback };
