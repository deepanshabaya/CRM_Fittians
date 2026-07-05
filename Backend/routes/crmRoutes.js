const express = require('express');
const { body, param } = require('express-validator');
const { authenticate }    = require('../middleware/authMiddleware');
const { requirePerm, requireCrmAccess } = require('../middleware/crmPermission');
const {
  listClients, createClient, updateClient, setClientStatus, deleteClient,
} = require('../controllers/crmController');

const router = express.Router();

// Every CRM route requires a valid JWT + a CRM role
router.use(authenticate, requireCrmAccess);

// GET  /api/crm/clients
router.get('/clients', requirePerm('clients.view'), listClients);

// POST /api/crm/clients
router.post(
  '/clients',
  requirePerm('clients.create'),
  [body('full_name').trim().notEmpty().withMessage('full_name is required')],
  createClient
);

// PUT  /api/crm/clients/:id
router.put(
  '/clients/:id',
  requirePerm('clients.edit'),
  [param('id').isInt().withMessage('id must be an integer')],
  updateClient
);

// PATCH /api/crm/clients/:id/status
router.patch(
  '/clients/:id/status',
  requirePerm('clients.status'),
  [
    param('id').isInt(),
    body('status').isIn(['active','inactive']),
  ],
  setClientStatus
);

// DELETE /api/crm/clients/:id
router.delete(
  '/clients/:id',
  requirePerm('clients.delete'),
  [param('id').isInt()],
  deleteClient
);

module.exports = router;
