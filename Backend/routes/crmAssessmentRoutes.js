const express = require('express');
const { param } = require('express-validator');
const { authenticate } = require('../middleware/authMiddleware');
const { requirePerm, requireCrmAccess } = require('../middleware/crmPermission');
const {
  listAssessments, getAssessment, createAssessment, deleteAssessment, clientsForPicker,
} = require('../controllers/crmAssessmentsController');

const router = express.Router();
router.use(authenticate, requireCrmAccess);

// Client picker (lightweight list for form dropdowns)
router.get('/assessments/clients-for-picker', requirePerm('assessments.create'), clientsForPicker);

router.get(   '/assessments',     requirePerm('assessments.view'),   listAssessments);
router.get(   '/assessments/:id', requirePerm('assessments.view'),   [param('id').isInt()], getAssessment);
router.post(  '/assessments',     requirePerm('assessments.create'),  createAssessment);
router.delete('/assessments/:id', requirePerm('assessments.edit'),   [param('id').isInt()], deleteAssessment);

module.exports = router;
