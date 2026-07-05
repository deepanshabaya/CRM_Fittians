const { query } = require('../config/db');

// In-process permission cache — avoids a DB round-trip on every request.
// Keyed by user_id. TTL: 5 minutes.
const _cache = new Map();
const CACHE_TTL = 5 * 60 * 1000;

async function _loadPermissions(userId) {
  const cached = _cache.get(userId);
  if (cached && cached.expiresAt > Date.now()) return cached.data;

  // Step 1: get the user's CRM role independently (no JOIN on permissions)
  const roleResult = await query(
    `SELECT r.name AS crm_role
     FROM   crm_user_roles cur
     JOIN   crm_roles r ON r.id = cur.role_id
     WHERE  cur.user_id = $1 AND cur.is_active = TRUE
     LIMIT  1`,
    [userId]
  );

  if (!roleResult.rows.length) {
    const data = { role: null, permissions: new Set() };
    _cache.set(userId, { data, expiresAt: Date.now() + CACHE_TTL });
    return data;
  }

  const crmRole = roleResult.rows[0].crm_role;

  // Step 2: Admin always gets every permission from the catalogue — no DB
  // assignment needed, prevents lockout when permissions table is empty.
  let permSet;
  if (crmRole === 'Admin') {
    const allPerms = await query('SELECT key FROM crm_permissions');
    permSet = new Set(allPerms.rows.map(r => r.key));
  } else {
    const permResult = await query(
      `SELECT p.key
       FROM   crm_user_roles cur
       JOIN   crm_role_permissions crp ON crp.role_id  = cur.role_id
       JOIN   crm_permissions p        ON p.id         = crp.permission_id
       WHERE  cur.user_id = $1 AND cur.is_active = TRUE`,
      [userId]
    );
    permSet = new Set(permResult.rows.map(r => r.key));
  }

  const data = { role: crmRole, permissions: permSet };
  _cache.set(userId, { data, expiresAt: Date.now() + CACHE_TTL });
  return data;
}

// Call this after updating a user's role or active status to force a fresh load.
function clearPermCache(userId) {
  _cache.delete(userId);
}

// Middleware factory: requirePerm('clients.delete')
function requirePerm(permKey) {
  return async (req, res, next) => {
    try {
      const { permissions, role } = await _loadPermissions(req.user.id);
      if (!role) {
        return res.status(403).json({ message: 'No CRM access. Ask an admin to assign you a CRM role.' });
      }
      if (!permissions.has(permKey)) {
        return res.status(403).json({ message: `Your role (${role}) does not have permission: ${permKey}` });
      }
      req.crmRole        = role;
      req.crmPermissions = permissions;
      next();
    } catch (err) {
      next(err);
    }
  };
}

// Middleware: block users with no CRM role at all (use on whole routers)
function requireCrmAccess(req, res, next) {
  _loadPermissions(req.user.id)
    .then(({ role }) => {
      if (!role) {
        return res.status(403).json({ message: 'No CRM access. Ask an admin to assign you a CRM role.' });
      }
      req.crmRole = role;
      next();
    })
    .catch(next);
}

module.exports = { requirePerm, requireCrmAccess, clearPermCache, _loadPermissions };
