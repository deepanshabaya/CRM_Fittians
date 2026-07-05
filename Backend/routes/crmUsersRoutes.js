const express = require('express');
const { body, param } = require('express-validator');
const { authenticate } = require('../middleware/authMiddleware');
const { requirePerm, requireCrmAccess } = require('../middleware/crmPermission');
const {
  getMe, listUsers, listRoles, listPermissions, updateRolePermissions,
  createUser, updateUser,
  assignRole, setUserStatus, deleteUser,
} = require('../controllers/crmUsersController');

const router = express.Router();

// All routes require a valid app JWT
router.use(authenticate);

// ── Current user ────────���───────────────────────────────────────
// GET /api/crm/me — called after every login; returns role + permission keys
router.get('/me', getMe);

// ── Role catalogue + permission matrix ──────────────────────────
router.get('/roles',       requireCrmAccess, listRoles);
router.get('/permissions', requireCrmAccess, listPermissions);

// PUT /api/crm/roles/:id/permissions — replace permissions for a role
router.put('/roles/:id/permissions', requirePerm('users.assign_role'), [
  param('id').isInt().withMessage('id must be an integer'),
], updateRolePermissions);

// ���─ CRM user management — Admin only ────────────────────────────
router.get(  '/users',             requirePerm('users.view'),        listUsers);
router.post( '/users',             requirePerm('users.create'),      [
  body('name').trim().notEmpty().withMessage('name required'),
  body('email').isEmail().withMessage('valid email required'),
  body('password').isLength({ min: 6 }).withMessage('password min 6 chars'),
  body('crm_role_id').isInt().withMessage('crm_role_id required'),
], createUser);

router.put(  '/users/:id',         requirePerm('users.edit'),        [
  param('id').isInt(),
], updateUser);

router.patch('/users/:id/role',    requirePerm('users.assign_role'), [
  param('id').isInt(),
  body('crm_role_id').isInt().withMessage('crm_role_id required'),
], assignRole);

router.patch('/users/:id/status',  requirePerm('users.edit'),        [
  param('id').isInt(),
  body('is_active').isBoolean().withMessage('is_active (boolean) required'),
], setUserStatus);

router.delete('/users/:id',        requirePerm('users.delete'),      [
  param('id').isInt(),
], deleteUser);

module.exports = router;
