const { pool } = require('../config/db');
pool.on('error', () => {}); // suppress ECONNRESET on Supabase pooler teardown

const migrate = async () => {
  console.log('--- CRM RBAC Migration ---');
  try {

    // ── 1. Roles ────────────────────────────────────────────
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_roles (
        id         SERIAL PRIMARY KEY,
        name       VARCHAR(50)  UNIQUE NOT NULL,
        label      VARCHAR(100),
        is_active  BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP   NOT NULL DEFAULT NOW()
      );
    `);
    await pool.query(`
      INSERT INTO crm_roles (name, label) VALUES
        ('Admin',      'Administrator — full access'),
        ('Operations', 'Operations — clients, leads, societies'),
        ('Trainer',    'Trainer — assessments and client view'),
        ('Dietitian',  'Dietitian — assessments and client view'),
        ('Accounts',   'Accounts — invoices and GST')
      ON CONFLICT (name) DO NOTHING;
    `);
    console.log('✅ crm_roles');

    // ── 2. Permissions catalogue ────────────────────────────
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_permissions (
        id     SERIAL PRIMARY KEY,
        key    VARCHAR(100) UNIQUE NOT NULL,
        label  VARCHAR(200),
        module VARCHAR(50)
      );
    `);
    await pool.query(`
      INSERT INTO crm_permissions (key, label, module) VALUES
        ('dashboard.view',     'View Dashboard',         'dashboard'),
        ('clients.view',       'View Clients',           'clients'),
        ('clients.create',     'Create Clients',         'clients'),
        ('clients.edit',       'Edit Clients',           'clients'),
        ('clients.delete',     'Delete Clients',         'clients'),
        ('clients.status',     'Change Client Status',   'clients'),
        ('leads.view',         'View Leads',             'leads'),
        ('leads.create',       'Create Leads',           'leads'),
        ('leads.edit',         'Edit Leads',             'leads'),
        ('leads.delete',       'Delete Leads',           'leads'),
        ('societies.view',     'View Societies',         'societies'),
        ('societies.create',   'Add Societies',          'societies'),
        ('societies.edit',     'Edit Societies',         'societies'),
        ('societies.delete',   'Delete Societies',       'societies'),
        ('trainers.view',      'View Trainers',          'trainers'),
        ('trainers.create',    'Add Trainers',           'trainers'),
        ('trainers.delete',    'Remove Trainers',        'trainers'),
        ('assessments.view',   'View Assessments',       'assessments'),
        ('assessments.create', 'Create Assessments',     'assessments'),
        ('assessments.edit',   'Edit Assessments',       'assessments'),
        ('invoice.view',       'View Invoices',          'finance'),
        ('invoice.create',     'Create Invoices',        'finance'),
        ('gst.view',           'View GST Log',           'finance'),
        ('gst.export',         'Export GST Data',        'finance'),
        ('renewals.view',      'View Renewal Clients',   'finance'),
        ('reminders.view',     'View Reminders',         'system'),
        ('settings.view',      'View Settings',          'system'),
        ('settings.edit',      'Edit Settings',          'system'),
        ('users.view',         'View CRM Users',         'users'),
        ('users.create',       'Create CRM Users',       'users'),
        ('users.edit',         'Edit CRM Users',         'users'),
        ('users.delete',       'Delete CRM Users',       'users'),
        ('users.assign_role',  'Assign CRM Roles',       'users')
      ON CONFLICT (key) DO NOTHING;
    `);
    console.log('✅ crm_permissions');

    // ── 3. Role → Permission mapping table (empty — assign via UI) ──
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_role_permissions (
        role_id       INTEGER NOT NULL REFERENCES crm_roles(id)       ON DELETE CASCADE,
        permission_id INTEGER NOT NULL REFERENCES crm_permissions(id) ON DELETE CASCADE,
        PRIMARY KEY (role_id, permission_id)
      );
    `);
    console.log('✅ crm_role_permissions (table ready, no assignments — assign via UI)');

    // ── 4. User → CRM role mapping ──────────────────────────
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_user_roles (
        user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        role_id    INTEGER NOT NULL    REFERENCES crm_roles(id) ON DELETE RESTRICT,
        is_active  BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        created_by INTEGER           REFERENCES users(id) ON DELETE SET NULL
      );
    `);

    // Auto-assign Admin CRM role to existing app-level admin users
    await pool.query(`
      INSERT INTO crm_user_roles (user_id, role_id)
      SELECT u.id, r.id
      FROM   users u
      JOIN   crm_roles r ON r.name = 'Admin'
      WHERE  u.role = 'admin'
      ON CONFLICT (user_id) DO NOTHING;
    `);
    console.log('✅ crm_user_roles (existing admins mapped)');

    console.log('--- CRM RBAC Migration Complete ✅ ---');
  } catch (err) {
    console.error('Migration failed:', err.message);
    process.exit(1);
  } finally {
    pool.end().catch(() => {}).finally(() => process.exit(0));
  }
};

migrate();
