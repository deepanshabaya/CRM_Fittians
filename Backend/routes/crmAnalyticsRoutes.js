const express = require('express');
const { param } = require('express-validator');
const { authenticate } = require('../middleware/authMiddleware');
const { requirePerm, requireCrmAccess } = require('../middleware/crmPermission');
const { crmAuditLog } = require('../middleware/crmAuditLog');
const {
  getBackendPnL, getRetention,
  listExpenses, createExpense, deleteExpense,
} = require('../controllers/crmAnalyticsController');
const { listAuditLog, auditSummary } = require('../controllers/crmAuditController');

const router = express.Router();
router.use(authenticate, requireCrmAccess, crmAuditLog);

// ── Analytics ──────────────────────────────────────────────────────────────────
router.get('/analytics/backend-pnl',  requirePerm('analytics.view'),   getBackendPnL);
router.get('/analytics/retention',    requirePerm('analytics.view'),   getRetention);

// ── Expenses ──────────────────────────────────────────────────────────────────
router.get(   '/expenses',            requirePerm('analytics.view'),   listExpenses);
router.post(  '/expenses',            requirePerm('analytics.manage'), createExpense);
router.delete('/expenses/:id',        requirePerm('analytics.manage'), [param('id').isInt()], deleteExpense);

// ── Audit log ─────────────────────────────────────────────────────────────────
router.get('/audit-log',         requirePerm('audit.view'), listAuditLog);
router.get('/audit-log/summary', requirePerm('audit.view'), auditSummary);

module.exports = router;
