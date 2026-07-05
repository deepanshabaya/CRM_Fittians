const { pool } = require('../config/db');
pool.on('error', () => {}); // suppress ECONNRESET on Supabase pooler teardown

const run = async () => {
  console.log('--- Reset CRM Role Permissions ---');
  try {
    const { rowCount } = await pool.query('DELETE FROM crm_role_permissions');
    console.log(`✅ Cleared ${rowCount} role-permission assignments`);
    console.log('Permissions catalogue (crm_permissions) is untouched.');
    console.log('Assign permissions to roles via the CRM Admin UI.');
    console.log('--- Done ✅ ---');
  } catch (err) {
    console.error('Failed:', err.message);
    process.exit(1);
  } finally {
    pool.end().catch(() => {}).finally(() => process.exit(0));
  }
};

run();
