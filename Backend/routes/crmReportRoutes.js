const express = require('express');
const { param } = require('express-validator');
const { authenticate } = require('../middleware/authMiddleware');
const { requirePerm, requireCrmAccess } = require('../middleware/crmPermission');
const { listReports, getReportData, createReport, deleteReport } = require('../controllers/crmReportsController');
const { listFeedback, getFeedbackStats, createFeedback, deleteFeedback } = require('../controllers/crmFeedbackController');

const router = express.Router();
router.use(authenticate, requireCrmAccess);

// ── Reports ───────────────────────────────────────────────────────────────────
router.get(   '/reports',                requirePerm('reports.view'),   listReports);
router.get(   '/reports/:id/data',       requirePerm('reports.view'),   [param('id').isInt()], getReportData);
router.post(  '/reports',                requirePerm('reports.create'),  createReport);
router.delete('/reports/:id',            requirePerm('reports.create'),  [param('id').isInt()], deleteReport);

// ── Feedback ──────────────────────────────────────────────────────────────────
router.get(   '/feedback/stats',         requirePerm('feedback.view'),   getFeedbackStats);
router.get(   '/feedback',               requirePerm('feedback.view'),   listFeedback);
router.post(  '/feedback',               requirePerm('feedback.create'),  createFeedback);
router.delete('/feedback/:id',           requirePerm('feedback.create'),  [param('id').isInt()], deleteFeedback);

module.exports = router;
