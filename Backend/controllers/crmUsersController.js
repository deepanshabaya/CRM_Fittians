const bcrypt = require('bcryptjs');
const { query } = require('../config/db');
const { clearPermCache, _loadPermissions } = require('../middleware/crmPermission');

// ── GET /api/crm/me ───────────────��───────────────────────────────────────────
// Returns the current user's CRM role + all permission keys.
// This is called by the frontend immediately after login.
const getMe = async (req, res, next) => {
  try {
    const { role, permissions } = await _loadPermissions(req.user.id);
    if (!role) {
      return res.status(403).json({ message: 'No CRM access. Ask an admin to assign you a CRM role.' });
    }
    const userRow = await query('SELECT id, name, email FROM users WHERE id = $1', [req.user.id]);
    res.json({
      user:        userRow.rows[0],
      crm_role:    role,
      permissions: [...permissions],
    });
  } catch (err) {
    next(err);
  }
};

// ── GET /api/crm/users ───────────��────────────────────────────────────────────
// List all users who have a CRM role assigned.
const listUsers = async (req, res, next) => {
  try {
    const result = await query(`
      SELECT
        u.id,
        u.name,
        u.email,
        u.role          AS app_role,
        r.name          AS crm_role,
        r.id            AS crm_role_id,
        cur.is_active,
        cur.created_at,
        cb.name         AS created_by_name
      FROM  crm_user_roles cur
      JOIN  users     u  ON u.id  = cur.user_id
      JOIN  crm_roles r  ON r.id  = cur.role_id
      LEFT  JOIN users cb ON cb.id = cur.created_by
      ORDER BY cur.created_at DESC
    `);
    res.json({ users: result.rows });
  } catch (err) {
    next(err);
  }
};

// ── GET /api/crm/roles ────────────────────────────────────────────────────────
// Returns all CRM roles with their assigned permission keys, plus the full
// catalogue of all available permissions (used by the permission editor UI).
const listRoles = async (req, res, next) => {
  try {
    const roles    = await query(`SELECT id, name, label FROM crm_roles WHERE is_active = TRUE ORDER BY id`);
    const perms    = await query(`
      SELECT crp.role_id, p.key
      FROM   crm_role_permissions crp
      JOIN   crm_permissions p ON p.id = crp.permission_id
      ORDER  BY p.module, p.key
    `);
    const allPerms = await query(`SELECT key, label, module FROM crm_permissions ORDER BY module, key`);

    const matrix = {};
    roles.rows.forEach(r => { matrix[r.id] = { ...r, permissions: [] }; });
    perms.rows.forEach(p => { if (matrix[p.role_id]) matrix[p.role_id].permissions.push(p.key); });

    res.json({ roles: Object.values(matrix), all_permissions: allPerms.rows });
  } catch (err) {
    next(err);
  }
};

// ── PUT /api/crm/roles/:id/permissions ────────────────────────────────────────
// Replace all permissions for a given role.
// Body: { permission_keys: ['dashboard.view', 'clients.view', ...] }
const updateRolePermissions = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { permission_keys } = req.body;
    if (!Array.isArray(permission_keys)) {
      return res.status(400).json({ message: 'permission_keys must be an array' });
    }

    const roleCheck = await query('SELECT id FROM crm_roles WHERE id = $1', [id]);
    if (!roleCheck.rows.length) return res.status(404).json({ message: 'Role not found' });

    await query('DELETE FROM crm_role_permissions WHERE role_id = $1', [id]);

    if (permission_keys.length > 0) {
      const permRows = await query(
        `SELECT id FROM crm_permissions WHERE key = ANY($1::text[])`,
        [permission_keys]
      );
      if (permRows.rows.length > 0) {
        const placeholders = permRows.rows.map((_, i) => `($1, $${i + 2})`).join(', ');
        const params = [id, ...permRows.rows.map(r => r.id)];
        await query(
          `INSERT INTO crm_role_permissions (role_id, permission_id) VALUES ${placeholders} ON CONFLICT DO NOTHING`,
          params
        );
      }
    }

    // Bust permission cache for every active user with this role
    const affected = await query(
      'SELECT user_id FROM crm_user_roles WHERE role_id = $1 AND is_active = TRUE',
      [id]
    );
    affected.rows.forEach(row => clearPermCache(row.user_id));

    res.json({ message: 'Permissions updated', count: permission_keys.length });
  } catch (err) {
    next(err);
  }
};

// ── POST /api/crm/users ────────────────────��───────────────────────���──────────
// Create a new CRM user. Creates or reuses an entry in the users table,
// then assigns the requested CRM role.
const createUser = async (req, res, next) => {
  try {
    const { name, email, password, crm_role_id } = req.body;
    if (!name || !email || !password || !crm_role_id) {
      return res.status(400).json({ message: 'name, email, password, crm_role_id are required' });
    }

    // Check role exists
    const roleRow = await query('SELECT id, name FROM crm_roles WHERE id = $1 AND is_active = TRUE', [crm_role_id]);
    if (!roleRow.rows.length) return res.status(400).json({ message: 'Invalid CRM role' });

    // Reuse existing user or create a new one
    let userId;
    const existing = await query('SELECT id FROM users WHERE email = $1', [email.toLowerCase().trim()]);
    if (existing.rows.length) {
      userId = existing.rows[0].id;
    } else {
      const hashed = await bcrypt.hash(password, 10);
      const inserted = await query(
        `INSERT INTO users (name, email, password, role) VALUES ($1,$2,$3,'admin') RETURNING id`,
        [name.trim(), email.toLowerCase().trim(), hashed]
      );
      userId = inserted.rows[0].id;
    }

    // Assign or update CRM role
    await query(`
      INSERT INTO crm_user_roles (user_id, role_id, is_active, created_by)
      VALUES ($1, $2, TRUE, $3)
      ON CONFLICT (user_id) DO UPDATE
        SET role_id = EXCLUDED.role_id,
            is_active = TRUE,
            created_by = EXCLUDED.created_by
    `, [userId, crm_role_id, req.user.id]);

    clearPermCache(userId);

    const user = await query(`
      SELECT u.id, u.name, u.email, r.name AS crm_role, cur.is_active
      FROM   crm_user_roles cur
      JOIN   users u     ON u.id = cur.user_id
      JOIN   crm_roles r ON r.id = cur.role_id
      WHERE  cur.user_id = $1
    `, [userId]);

    res.status(201).json({ user: user.rows[0] });
  } catch (err) {
    next(err);
  }
};

// ── PUT /api/crm/users/:id ──────────────────��─────────────────────────���───────
// Update user name / email (not password or role — use dedicated endpoints).
const updateUser = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, email } = req.body;
    await query(
      `UPDATE users SET
         name  = COALESCE($1, name),
         email = COALESCE($2, email)
       WHERE id = $3`,
      [name || null, email ? email.toLowerCase().trim() : null, id]
    );
    res.json({ message: 'User updated' });
  } catch (err) {
    next(err);
  }
};

// ── PATCH /api/crm/users/:id/role ─────────────────────────────────────────────
// Reassign a different CRM role to this user.
const assignRole = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { crm_role_id } = req.body;
    if (!crm_role_id) return res.status(400).json({ message: 'crm_role_id required' });

    // Prevent demoting the only active Admin
    const roleRow = await query('SELECT name FROM crm_roles WHERE id = $1', [crm_role_id]);
    if (!roleRow.rows.length) return res.status(400).json({ message: 'Invalid role' });
    if (roleRow.rows[0].name !== 'Admin') {
      const adminCount = await query(
        `SELECT COUNT(*) FROM crm_user_roles cur
         JOIN crm_roles r ON r.id = cur.role_id
         WHERE r.name = 'Admin' AND cur.is_active = TRUE AND cur.user_id != $1`, [id]
      );
      if (parseInt(adminCount.rows[0].count) === 0) {
        return res.status(400).json({ message: 'Cannot change role — this is the only active Admin.' });
      }
    }

    await query(
      'UPDATE crm_user_roles SET role_id = $1 WHERE user_id = $2',
      [crm_role_id, id]
    );
    clearPermCache(parseInt(id));
    res.json({ message: 'Role updated' });
  } catch (err) {
    next(err);
  }
};

// ── PATCH /api/crm/users/:id/status ──────────────────────────────────────────
// Enable or disable a CRM user's access.
const setUserStatus = async (req, res, next) => {
  try {
    const { id }       = req.params;
    const { is_active } = req.body;
    if (typeof is_active !== 'boolean') {
      return res.status(400).json({ message: 'is_active (boolean) required' });
    }

    // Prevent disabling the last active Admin
    if (!is_active) {
      const adminCount = await query(
        `SELECT COUNT(*) FROM crm_user_roles cur
         JOIN crm_roles r ON r.id = cur.role_id
         WHERE r.name = 'Admin' AND cur.is_active = TRUE AND cur.user_id != $1`, [id]
      );
      if (parseInt(adminCount.rows[0].count) === 0) {
        return res.status(400).json({ message: 'Cannot disable — this is the only active Admin.' });
      }
    }

    await query('UPDATE crm_user_roles SET is_active = $1 WHERE user_id = $2', [is_active, id]);
    clearPermCache(parseInt(id));
    res.json({ message: is_active ? 'User enabled' : 'User disabled' });
  } catch (err) {
    next(err);
  }
};

// ── DELETE /api/crm/users/:id ──────────────────���──────────────────────────────
// Removes the CRM role from this user (does NOT delete the user account).
const deleteUser = async (req, res, next) => {
  try {
    const { id } = req.params;

    // Prevent deleting the last Admin
    const adminCount = await query(
      `SELECT COUNT(*) FROM crm_user_roles cur
       JOIN crm_roles r ON r.id = cur.role_id
       WHERE r.name = 'Admin' AND cur.is_active = TRUE AND cur.user_id != $1`, [id]
    );
    if (parseInt(adminCount.rows[0].count) === 0) {
      const thisRole = await query(
        `SELECT r.name FROM crm_user_roles cur JOIN crm_roles r ON r.id = cur.role_id WHERE cur.user_id = $1`, [id]
      );
      if (thisRole.rows[0]?.name === 'Admin') {
        return res.status(400).json({ message: 'Cannot remove the only Admin from CRM.' });
      }
    }

    await query('DELETE FROM crm_user_roles WHERE user_id = $1', [id]);
    clearPermCache(parseInt(id));
    res.json({ message: 'CRM access removed' });
  } catch (err) {
    next(err);
  }
};

// ── GET /api/crm/permissions ──────────────────────────────────────────────────
// Full permission catalogue — used by the frontend Permission Matrix + role editor.
const listPermissions = async (req, res, next) => {
  try {
    const result = await query(
      `SELECT id, key, label, module FROM crm_permissions ORDER BY module, key`
    );
    res.json({ permissions: result.rows });
  } catch (err) { next(err); }
};

module.exports = { getMe, listUsers, listRoles, listPermissions, updateRolePermissions, createUser, updateUser, assignRole, setUserStatus, deleteUser };
