const { query } = require('../config/db');

// ── GET /api/crm/analytics/backend-pnl?year= ──────────────────────────────────
// Returns society payouts + expenses by month (revenue comes from client-side gstLog)
const getBackendPnL = async (req, res, next) => {
  try {
    const year = +(req.query.year || new Date().getFullYear());

    // Society payouts per month
    const payoutsQ = await query(`
      SELECT
        payout_month   AS month,
        payout_year    AS year,
        SUM(payout_amount)::float  AS total_payouts,
        COUNT(*)::int              AS payout_count
      FROM  crm_society_payouts
      WHERE payout_year = $1 AND status IN ('pending','paid')
      GROUP BY payout_month, payout_year
      ORDER BY payout_month
    `, [year]);

    // Expenses per month
    const expensesQ = await query(`
      SELECT
        expense_month  AS month,
        expense_year   AS year,
        SUM(amount)::float  AS total_expenses,
        COUNT(*)::int       AS expense_count
      FROM  crm_expenses
      WHERE expense_year = $1
      GROUP BY expense_month, expense_year
      ORDER BY expense_month
    `, [year]);

    // Expenses by category (for the full year)
    const catQ = await query(`
      SELECT category, SUM(amount)::float AS total
      FROM  crm_expenses
      WHERE expense_year = $1
      GROUP BY category
      ORDER BY total DESC
    `, [year]);

    // Build month-indexed maps
    const payoutMap   = {};
    const expenseMap  = {};
    payoutsQ.rows.forEach(r  => { payoutMap[r.month]  = r; });
    expensesQ.rows.forEach(r => { expenseMap[r.month] = r; });

    // Build full 12-month array (months with no data get zeros)
    const monthly = Array.from({ length: 12 }, (_, i) => {
      const m = i + 1;
      return {
        month:          m,
        year,
        total_payouts:  payoutMap[m]?.total_payouts  || 0,
        payout_count:   payoutMap[m]?.payout_count   || 0,
        total_expenses: expenseMap[m]?.total_expenses || 0,
        expense_count:  expenseMap[m]?.expense_count  || 0,
      };
    });

    const summary = {
      total_payouts:  monthly.reduce((s, m) => s + m.total_payouts,  0),
      total_expenses: monthly.reduce((s, m) => s + m.total_expenses, 0),
    };

    res.json({ year, monthly, summary, expense_categories: catQ.rows });
  } catch (err) { next(err); }
};

// ── GET /api/crm/analytics/retention ─────────────────────────────────────────
const getRetention = async (req, res, next) => {
  try {
    const months = +(req.query.months || 12);

    // Current snapshot
    const snap = await query(`
      SELECT
        COUNT(*)::int                                       AS total,
        COUNT(CASE WHEN status='active'   THEN 1 END)::int AS active,
        COUNT(CASE WHEN status='inactive' THEN 1 END)::int AS inactive
      FROM crm_clients
    `);
    const { total, active, inactive } = snap.rows[0];
    const retention_pct = total > 0 ? Math.round((active / total) * 1000) / 10 : 0;
    const churn_pct     = total > 0 ? Math.round((inactive / total) * 1000) / 10 : 0;

    // Plan-wise breakdown
    const plans = await query(`
      SELECT
        COALESCE(plan, 'No Plan') AS plan,
        COUNT(*)::int                                       AS total,
        COUNT(CASE WHEN status='active'   THEN 1 END)::int AS active,
        COUNT(CASE WHEN status='inactive' THEN 1 END)::int AS inactive
      FROM crm_clients
      GROUP BY plan
      ORDER BY total DESC
    `);

    // Monthly new clients (last N months)
    const newClients = await query(`
      SELECT
        TO_CHAR(DATE_TRUNC('month', created_at), 'Mon YY')  AS label,
        DATE_TRUNC('month', created_at)                      AS month_dt,
        COUNT(*)::int                                         AS new_count
      FROM crm_clients
      WHERE created_at >= NOW() - ($1 || ' months')::INTERVAL
      GROUP BY DATE_TRUNC('month', created_at)
      ORDER BY month_dt
    `, [months]);

    // Monthly churned clients (last N months)
    const churned = await query(`
      SELECT
        TO_CHAR(DATE_TRUNC('month', inactive_date), 'Mon YY') AS label,
        DATE_TRUNC('month', inactive_date)                     AS month_dt,
        COUNT(*)::int                                           AS churn_count
      FROM crm_clients
      WHERE inactive_date >= CURRENT_DATE - ($1 || ' months')::INTERVAL
        AND inactive_date IS NOT NULL
      GROUP BY DATE_TRUNC('month', inactive_date)
      ORDER BY month_dt
    `, [months]);

    // Build aligned month series
    const labelSet = new Set([
      ...newClients.rows.map(r => r.label),
      ...churned.rows.map(r => r.label),
    ]);
    const churnMap = {};
    churned.rows.forEach(r => { churnMap[r.label] = r.churn_count; });
    const newMap = {};
    newClients.rows.forEach(r => { newMap[r.label] = r.new_count; });

    const monthlyTrend = [...labelSet].sort().map(label => ({
      label,
      new_clients: newMap[label]  || 0,
      churned:     churnMap[label] || 0,
    }));

    // Trainer-wise active client distribution
    const trainerDist = await query(`
      SELECT
        COALESCE(u.name, 'Unassigned') AS trainer_name,
        COUNT(c.id)::int               AS client_count
      FROM crm_clients c
      LEFT JOIN trainers t ON t.id = c.trainer_id
      LEFT JOIN users    u ON u.id = t.user_id
      WHERE c.status = 'active'
      GROUP BY u.name
      ORDER BY client_count DESC
      LIMIT 10
    `);

    res.json({
      current: { total, active, inactive, retention_pct, churn_pct },
      monthly_trend: monthlyTrend,
      plan_breakdown: plans.rows,
      trainer_distribution: trainerDist.rows,
    });
  } catch (err) { next(err); }
};

// ── Expenses CRUD ─────────────────────────────────────────────────────────────
const listExpenses = async (req, res, next) => {
  try {
    const { year, month, category } = req.query;
    const conds = [], params = [];
    if (year)     { params.push(+year);     conds.push(`expense_year  = $${params.length}`); }
    if (month)    { params.push(+month);    conds.push(`expense_month = $${params.length}`); }
    if (category) { params.push(category); conds.push(`category = $${params.length}`); }
    const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';

    const rows = await query(`
      SELECT e.*, u.name AS created_by_name
      FROM   crm_expenses e
      JOIN   users u ON u.id = e.created_by
      ${where}
      ORDER  BY e.expense_date DESC, e.id DESC
    `, params);

    res.json({ expenses: rows.rows });
  } catch (err) { next(err); }
};

const createExpense = async (req, res, next) => {
  try {
    const { expense_date, category, description, amount } = req.body;
    if (!category) return res.status(400).json({ message: 'category required' });
    if (!amount)   return res.status(400).json({ message: 'amount required' });

    const dateStr = expense_date || new Date().toISOString().slice(0, 10);
    const d = new Date(dateStr);
    const expense_month = d.getMonth() + 1;
    const expense_year  = d.getFullYear();

    const result = await query(`
      INSERT INTO crm_expenses (expense_date, category, description, amount, expense_month, expense_year, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7)
      RETURNING id
    `, [dateStr, category, description || null, +amount, expense_month, expense_year, req.user.id]);

    res.status(201).json({ expense_id: result.rows[0].id });
  } catch (err) { next(err); }
};

const deleteExpense = async (req, res, next) => {
  try {
    const { id } = req.params;
    await query('DELETE FROM crm_expenses WHERE id = $1', [id]);
    res.json({ message: 'Deleted' });
  } catch (err) { next(err); }
};

module.exports = {
  getBackendPnL, getRetention,
  listExpenses, createExpense, deleteExpense,
};
