const { query } = require('../config/db');

// ── GET /api/crm/audit-log ────────────────────────────────────────────────────
const listAuditLog = async (req, res, next) => {
  try {
    const { user_id, resource_type, date_from, date_to, limit = 100, offset = 0 } = req.query;
    const conds = [], params = [];

    if (user_id)       { params.push(+user_id);      conds.push(`a.user_id = $${params.length}`); }
    if (resource_type) { params.push(resource_type); conds.push(`a.resource_type = $${params.length}`); }
    if (date_from)     { params.push(date_from);     conds.push(`a.created_at >= $${params.length}::date`); }
    if (date_to)       { params.push(date_to);       conds.push(`a.created_at < ($${params.length}::date + interval '1 day')`); }

    const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
    params.push(+limit, +offset);

    const rows = await query(`
      SELECT
        a.id, a.method, a.path, a.resource_type, a.resource_id,
        a.status_code, a.ip_address, a.created_at,
        u.name AS user_name, u.email AS user_email
      FROM  crm_audit_log a
      LEFT  JOIN users u ON u.id = a.user_id
      ${where}
      ORDER BY a.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `, params);

    const countRows = await query(
      `SELECT COUNT(*) FROM crm_audit_log a ${where}`,
      conds.length ? params.slice(0, -2) : []
    );

    res.json({ entries: rows.rows, total: parseInt(countRows.rows[0].count) });
  } catch (err) { next(err); }
};

// ── GET /api/crm/audit-log/summary ───────────────────────────────────────────
const auditSummary = async (req, res, next) => {
  try {
    const top = await query(`
      SELECT
        resource_type,
        COUNT(*)::int                                          AS total,
        COUNT(CASE WHEN method = 'POST'   THEN 1 END)::int   AS creates,
        COUNT(CASE WHEN method = 'PUT'    THEN 1 END)::int   AS updates,
        COUNT(CASE WHEN method = 'DELETE' THEN 1 END)::int   AS deletes
      FROM crm_audit_log
      WHERE created_at >= NOW() - INTERVAL '30 days'
      GROUP BY resource_type
      ORDER BY total DESC
      LIMIT 10
    `);

    const users = await query(`
      SELECT u.name, COUNT(a.id)::int AS actions
      FROM crm_audit_log a
      JOIN users u ON u.id = a.user_id
      WHERE a.created_at >= NOW() - INTERVAL '30 days'
      GROUP BY u.name
      ORDER BY actions DESC
      LIMIT 5
    `);

    const daily = await query(`
      SELECT
        DATE(created_at)   AS day,
        COUNT(*)::int      AS actions
      FROM crm_audit_log
      WHERE created_at >= NOW() - INTERVAL '14 days'
      GROUP BY DATE(created_at)
      ORDER BY day
    `);

    res.json({ by_resource: top.rows, by_user: users.rows, daily: daily.rows });
  } catch (err) { next(err); }
};

module.exports = { listAuditLog, auditSummary };
