const { query } = require('../config/db');

// ── GST-inclusive split ────────────────────────────────────────────────────────
// amount_paid is the total the client paid (tax inclusive).
// gst_amount = amount_paid × gst_rate / (100 + gst_rate)
// net_amount = amount_paid − gst_amount
function splitGST(amountPaid, gstRate) {
  const gst = Math.round((amountPaid * gstRate / (100 + gstRate)) * 100) / 100;
  const net = Math.round((amountPaid - gst) * 100) / 100;
  return { gst_amount: gst, net_amount: net };
}

// ══ SOCIETIES MASTER ══════════════════════════════════════════════════════════

const listSocieties = async (req, res, next) => {
  try {
    const rows = await query(`
      SELECT
        s.*,
        COUNT(DISTINCT c.id)::int                AS client_count,
        COALESCE(SUM(p.payout_amount), 0)::float  AS total_paid_out
      FROM  crm_revenue_societies s
      LEFT  JOIN crm_clients c ON c.revenue_society_id = s.id AND c.status = 'active'
      LEFT  JOIN crm_society_payouts p ON p.society_id = s.id AND p.status = 'paid'
      GROUP BY s.id
      ORDER BY s.name
    `);
    res.json({ societies: rows.rows });
  } catch (err) { next(err); }
};

const getSociety = async (req, res, next) => {
  try {
    const { id } = req.params;
    const row = await query('SELECT * FROM crm_revenue_societies WHERE id = $1', [id]);
    if (!row.rows.length) return res.status(404).json({ message: 'Society not found' });
    res.json({ society: row.rows[0] });
  } catch (err) { next(err); }
};

const createSociety = async (req, res, next) => {
  try {
    const { name, contact_name, contact_phone, address, fee_model, fixed_amount, percentage, gst_rate, notes } = req.body;
    if (!name) return res.status(400).json({ message: 'name is required' });
    if (!fee_model) return res.status(400).json({ message: 'fee_model is required' });
    if (fee_model === 'fixed'      && (fixed_amount == null || +fixed_amount <= 0))
      return res.status(400).json({ message: 'fixed_amount required for fixed model' });
    if (fee_model === 'percentage' && (percentage   == null || +percentage <= 0))
      return res.status(400).json({ message: 'percentage required for percentage model' });

    const result = await query(`
      INSERT INTO crm_revenue_societies
        (name, contact_name, contact_phone, address, fee_model, fixed_amount, percentage, gst_rate, notes, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      RETURNING id
    `, [name, contact_name||null, contact_phone||null, address||null, fee_model,
        fixed_amount||null, percentage||null, gst_rate||5, notes||null, req.user.id]);
    res.status(201).json({ id: result.rows[0].id });
  } catch (err) { next(err); }
};

const updateSociety = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, contact_name, contact_phone, address, fee_model, fixed_amount, percentage, gst_rate, notes, is_active } = req.body;
    await query(`
      UPDATE crm_revenue_societies SET
        name=$1, contact_name=$2, contact_phone=$3, address=$4,
        fee_model=$5, fixed_amount=$6, percentage=$7, gst_rate=$8,
        notes=$9, is_active=$10
      WHERE id=$11
    `, [name, contact_name||null, contact_phone||null, address||null, fee_model,
        fixed_amount||null, percentage||null, gst_rate||5,
        notes||null, is_active !== false, id]);
    res.json({ message: 'Updated' });
  } catch (err) { next(err); }
};

const deleteSociety = async (req, res, next) => {
  try {
    const { id } = req.params;
    // Unmap clients first
    await query('UPDATE crm_clients SET revenue_society_id = NULL WHERE revenue_society_id = $1', [id]);
    await query('DELETE FROM crm_revenue_societies WHERE id = $1', [id]);
    res.json({ message: 'Deleted' });
  } catch (err) { next(err); }
};

// ══ CLIENT → SOCIETY MAPPING ══════════════════════════════════════════════════

const listMappedClients = async (req, res, next) => {
  try {
    const { society_id, unmapped } = req.query;
    let sql, params = [];

    if (unmapped === 'true') {
      sql = `
        SELECT c.id, c.client_uid, c.full_name, c.phone, c.plan, c.status, c.membership_end
        FROM   crm_clients c
        WHERE  c.revenue_society_id IS NULL AND c.status = 'active'
        ORDER  BY c.full_name
      `;
    } else if (society_id) {
      params = [society_id];
      sql = `
        SELECT c.id, c.client_uid, c.full_name, c.phone, c.plan, c.status, c.membership_end,
               s.name AS society_name, s.id AS society_id
        FROM   crm_clients c
        JOIN   crm_revenue_societies s ON s.id = c.revenue_society_id
        WHERE  c.revenue_society_id = $1
        ORDER  BY c.full_name
      `;
    } else {
      sql = `
        SELECT c.id, c.client_uid, c.full_name, c.phone, c.plan, c.status, c.membership_end,
               s.name AS society_name, s.id AS society_id
        FROM   crm_clients c
        LEFT   JOIN crm_revenue_societies s ON s.id = c.revenue_society_id
        ORDER  BY s.name NULLS LAST, c.full_name
      `;
    }
    const rows = await query(sql, params);
    res.json({ clients: rows.rows });
  } catch (err) { next(err); }
};

const assignClientSociety = async (req, res, next) => {
  try {
    const { client_id, society_id } = req.body;
    if (!client_id) return res.status(400).json({ message: 'client_id required' });
    await query(
      'UPDATE crm_clients SET revenue_society_id = $1 WHERE id = $2',
      [society_id || null, client_id]
    );
    res.json({ message: 'Mapped' });
  } catch (err) { next(err); }
};

// ══ CLIENT PAYMENTS ═══════════════════════════════════════════════════════════

const listPayments = async (req, res, next) => {
  try {
    const { society_id, client_id, month, year, limit = 100, offset = 0 } = req.query;
    const conds = [], params = [];

    if (society_id) { params.push(society_id); conds.push(`rs.id = $${params.length}`); }
    if (client_id)  { params.push(client_id);  conds.push(`p.client_id = $${params.length}`); }
    if (month)      { params.push(+month);      conds.push(`p.period_month = $${params.length}`); }
    if (year)       { params.push(+year);       conds.push(`p.period_year = $${params.length}`); }

    const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
    params.push(+limit, +offset);

    const rows = await query(`
      SELECT
        p.id, p.payment_date, p.amount_paid, p.gst_rate, p.gst_amount, p.net_amount,
        p.period_month, p.period_year, p.invoice_ref, p.notes, p.created_at,
        c.client_uid, c.full_name AS client_name,
        rs.id AS society_id, rs.name AS society_name,
        u.name AS created_by_name
      FROM  crm_client_payments p
      JOIN  crm_clients c ON c.id = p.client_id
      LEFT  JOIN crm_revenue_societies rs ON rs.id = c.revenue_society_id
      JOIN  users u ON u.id = p.created_by
      ${where}
      ORDER BY p.payment_date DESC, p.id DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `, params);

    res.json({ payments: rows.rows });
  } catch (err) { next(err); }
};

const createPayment = async (req, res, next) => {
  try {
    const { client_id, payment_date, amount_paid, gst_rate = 5, period_month, period_year, invoice_ref, notes } = req.body;
    if (!client_id)    return res.status(400).json({ message: 'client_id required' });
    if (!amount_paid)  return res.status(400).json({ message: 'amount_paid required' });
    if (!period_month || !period_year) return res.status(400).json({ message: 'period_month and period_year required' });

    const { gst_amount, net_amount } = splitGST(+amount_paid, +gst_rate);

    const result = await query(`
      INSERT INTO crm_client_payments
        (client_id, payment_date, amount_paid, gst_rate, gst_amount, net_amount,
         period_month, period_year, invoice_ref, notes, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      RETURNING id
    `, [client_id, payment_date || new Date().toISOString().slice(0,10),
        +amount_paid, +gst_rate, gst_amount, net_amount,
        +period_month, +period_year, invoice_ref||null, notes||null, req.user.id]);

    res.status(201).json({ payment_id: result.rows[0].id, gst_amount, net_amount });
  } catch (err) { next(err); }
};

const deletePayment = async (req, res, next) => {
  try {
    const { id } = req.params;
    await query('DELETE FROM crm_client_payments WHERE id = $1', [id]);
    res.json({ message: 'Deleted' });
  } catch (err) { next(err); }
};

// ══ PAYOUTS ═══════════════════════════════════════════════════════════════════

const previewPayout = async (req, res, next) => {
  try {
    const { society_id, month, year } = req.query;
    if (!society_id || !month || !year) return res.status(400).json({ message: 'society_id, month, year required' });

    const soc = await query('SELECT * FROM crm_revenue_societies WHERE id = $1', [society_id]);
    if (!soc.rows.length) return res.status(404).json({ message: 'Society not found' });
    const s = soc.rows[0];

    // Aggregate all payments for clients in this society for the given month/year
    const agg = await query(`
      SELECT
        COUNT(DISTINCT p.client_id)::int          AS client_count,
        COALESCE(SUM(p.amount_paid), 0)::float    AS total_billed,
        COALESCE(SUM(p.gst_amount), 0)::float     AS total_gst,
        COALESCE(SUM(p.net_amount), 0)::float     AS net_revenue
      FROM  crm_client_payments p
      JOIN  crm_clients c ON c.id = p.client_id AND c.revenue_society_id = $1
      WHERE p.period_month = $2 AND p.period_year = $3
    `, [society_id, +month, +year]);

    const { client_count, total_billed, total_gst, net_revenue } = agg.rows[0];

    let payout_amount;
    if (s.fee_model === 'fixed') {
      payout_amount = Math.round(+s.fixed_amount * client_count * 100) / 100;
    } else {
      payout_amount = Math.round(net_revenue * +s.percentage / 100 * 100) / 100;
    }

    // Check if a payout already exists
    const existing = await query(
      'SELECT id, status FROM crm_society_payouts WHERE society_id=$1 AND payout_month=$2 AND payout_year=$3',
      [society_id, +month, +year]
    );

    // Per-client breakdown
    const breakdown = await query(`
      SELECT
        c.client_uid, c.full_name AS client_name,
        COUNT(p.id)::int           AS payment_count,
        SUM(p.amount_paid)::float  AS total_paid,
        SUM(p.gst_amount)::float   AS total_gst,
        SUM(p.net_amount)::float   AS total_net
      FROM  crm_client_payments p
      JOIN  crm_clients c ON c.id = p.client_id AND c.revenue_society_id = $1
      WHERE p.period_month = $2 AND p.period_year = $3
      GROUP BY c.id, c.client_uid, c.full_name
      ORDER BY c.full_name
    `, [society_id, +month, +year]);

    res.json({
      society: s,
      client_count, total_billed, total_gst, net_revenue, payout_amount,
      existing: existing.rows[0] || null,
      breakdown: breakdown.rows,
    });
  } catch (err) { next(err); }
};

const savePayout = async (req, res, next) => {
  try {
    const { society_id, month, year, notes } = req.body;
    if (!society_id || !month || !year) return res.status(400).json({ message: 'society_id, month, year required' });

    const soc = await query('SELECT * FROM crm_revenue_societies WHERE id = $1', [society_id]);
    if (!soc.rows.length) return res.status(404).json({ message: 'Society not found' });
    const s = soc.rows[0];

    const agg = await query(`
      SELECT
        COUNT(DISTINCT p.client_id)::int          AS client_count,
        COALESCE(SUM(p.amount_paid), 0)::float    AS total_billed,
        COALESCE(SUM(p.gst_amount), 0)::float     AS total_gst,
        COALESCE(SUM(p.net_amount), 0)::float     AS net_revenue
      FROM  crm_client_payments p
      JOIN  crm_clients c ON c.id = p.client_id AND c.revenue_society_id = $1
      WHERE p.period_month = $2 AND p.period_year = $3
    `, [society_id, +month, +year]);

    const { client_count, total_billed, total_gst, net_revenue } = agg.rows[0];

    let payout_amount;
    if (s.fee_model === 'fixed') {
      payout_amount = Math.round(+s.fixed_amount * client_count * 100) / 100;
    } else {
      payout_amount = Math.round(net_revenue * +s.percentage / 100 * 100) / 100;
    }

    // Upsert (re-calculate if already exists and still pending)
    const result = await query(`
      INSERT INTO crm_society_payouts
        (society_id, payout_month, payout_year, client_count, total_billed, total_gst,
         net_revenue, payout_amount, fee_model_snapshot, rate_snapshot, notes, generated_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      ON CONFLICT (society_id, payout_month, payout_year)
      DO UPDATE SET
        client_count       = EXCLUDED.client_count,
        total_billed       = EXCLUDED.total_billed,
        total_gst          = EXCLUDED.total_gst,
        net_revenue        = EXCLUDED.net_revenue,
        payout_amount      = EXCLUDED.payout_amount,
        fee_model_snapshot = EXCLUDED.fee_model_snapshot,
        rate_snapshot      = EXCLUDED.rate_snapshot,
        notes              = EXCLUDED.notes,
        generated_by       = EXCLUDED.generated_by,
        generated_at       = NOW()
      WHERE crm_society_payouts.status = 'pending'
      RETURNING id
    `, [society_id, +month, +year, client_count, total_billed, total_gst,
        net_revenue, payout_amount,
        s.fee_model, s.fee_model === 'fixed' ? +s.fixed_amount : +s.percentage,
        notes||null, req.user.id]);

    res.status(201).json({ payout_id: result.rows[0]?.id, payout_amount });
  } catch (err) { next(err); }
};

const listPayouts = async (req, res, next) => {
  try {
    const { society_id, status, year } = req.query;
    const conds = [], params = [];
    if (society_id) { params.push(society_id); conds.push(`p.society_id = $${params.length}`); }
    if (status)     { params.push(status);      conds.push(`p.status = $${params.length}`); }
    if (year)       { params.push(+year);        conds.push(`p.payout_year = $${params.length}`); }
    const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';

    const rows = await query(`
      SELECT
        p.*, s.name AS society_name,
        u.name AS generated_by_name,
        pb.name AS paid_by_name
      FROM  crm_society_payouts p
      JOIN  crm_revenue_societies s ON s.id = p.society_id
      JOIN  users u ON u.id = p.generated_by
      LEFT  JOIN users pb ON pb.id = p.paid_by
      ${where}
      ORDER BY p.payout_year DESC, p.payout_month DESC, s.name
    `, params);
    res.json({ payouts: rows.rows });
  } catch (err) { next(err); }
};

const markPayoutPaid = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { notes } = req.body;
    await query(`
      UPDATE crm_society_payouts
      SET status='paid', paid_at=NOW(), paid_by=$1, notes=COALESCE($2, notes)
      WHERE id=$3 AND status='pending'
    `, [req.user.id, notes||null, id]);
    res.json({ message: 'Marked as paid' });
  } catch (err) { next(err); }
};

const cancelPayout = async (req, res, next) => {
  try {
    const { id } = req.params;
    await query(`UPDATE crm_society_payouts SET status='cancelled' WHERE id=$1 AND status='pending'`, [id]);
    res.json({ message: 'Cancelled' });
  } catch (err) { next(err); }
};

const deletePayout = async (req, res, next) => {
  try {
    const { id } = req.params;
    await query(`DELETE FROM crm_society_payouts WHERE id=$1 AND status='pending'`, [id]);
    res.json({ message: 'Deleted' });
  } catch (err) { next(err); }
};

module.exports = {
  listSocieties, getSociety, createSociety, updateSociety, deleteSociety,
  listMappedClients, assignClientSociety,
  listPayments, createPayment, deletePayment,
  previewPayout, savePayout, listPayouts, markPayoutPaid, cancelPayout, deletePayout,
};
