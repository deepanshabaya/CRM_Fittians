const express = require('express');
const { param } = require('express-validator');
const { authenticate } = require('../middleware/authMiddleware');
const { requirePerm, requireCrmAccess } = require('../middleware/crmPermission');
const {
  listSocieties, getSociety, createSociety, updateSociety, deleteSociety,
  listMappedClients, assignClientSociety,
  listPayments, createPayment, deletePayment,
  previewPayout, savePayout, listPayouts, markPayoutPaid, cancelPayout, deletePayout,
} = require('../controllers/crmSocietyRevenueController');

const router = express.Router();
router.use(authenticate, requireCrmAccess);

// ── Society master ────────────────────────────────────────────────────────────
router.get(   '/revenue-societies',                requirePerm('society_revenue.view'),   listSocieties);
router.get(   '/revenue-societies/:id',            requirePerm('society_revenue.view'),   [param('id').isInt()], getSociety);
router.post(  '/revenue-societies',                requirePerm('society_revenue.manage'), createSociety);
router.put(   '/revenue-societies/:id',            requirePerm('society_revenue.manage'), [param('id').isInt()], updateSociety);
router.delete('/revenue-societies/:id',            requirePerm('society_revenue.manage'), [param('id').isInt()], deleteSociety);

// ── Client → society mapping ──────────────────────────────────────────────────
router.get(   '/revenue-clients',                  requirePerm('society_revenue.view'),   listMappedClients);
router.post(  '/revenue-clients/assign',           requirePerm('society_revenue.manage'), assignClientSociety);

// ── Payments ──────────────────────────────────────────────────────────────────
router.get(   '/revenue-payments',                 requirePerm('society_revenue.view'),   listPayments);
router.post(  '/revenue-payments',                 requirePerm('society_revenue.manage'), createPayment);
router.delete('/revenue-payments/:id',             requirePerm('society_revenue.manage'), [param('id').isInt()], deletePayment);

// ── Payouts ───────────────────────────────────────────────────────────────────
router.get(   '/revenue-payouts/preview',          requirePerm('society_revenue.view'),   previewPayout);
router.get(   '/revenue-payouts',                  requirePerm('society_revenue.view'),   listPayouts);
router.post(  '/revenue-payouts',                  requirePerm('society_revenue.manage'), savePayout);
router.post(  '/revenue-payouts/:id/mark-paid',    requirePerm('society_revenue.manage'), [param('id').isInt()], markPayoutPaid);
router.post(  '/revenue-payouts/:id/cancel',       requirePerm('society_revenue.manage'), [param('id').isInt()], cancelPayout);
router.delete('/revenue-payouts/:id',              requirePerm('society_revenue.manage'), [param('id').isInt()], deletePayout);

module.exports = router;
