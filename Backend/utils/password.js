/**
 * Password hashing helpers (bcrypt).
 *
 * The app historically stored passwords in plaintext in users.password. These
 * helpers let us move to bcrypt without forcing a password reset:
 *   - New/changed passwords are hashed.
 *   - On login, verifyPassword() accepts either a bcrypt hash or a legacy
 *     plaintext value; callers re-hash legacy matches on successful login so
 *     each user transparently upgrades the next time they sign in.
 *   - A one-off migration (migrations/hash_existing_passwords.js) hashes any
 *     remaining plaintext rows in bulk.
 */
const bcrypt = require('bcryptjs');

const SALT_ROUNDS = 10;

// bcrypt hashes start with $2a$ / $2b$ / $2y$. Anything else is legacy plaintext.
const isHashed = (value) => typeof value === 'string' && /^\$2[aby]\$/.test(value);

const hashPassword = (plain) => bcrypt.hash(String(plain), SALT_ROUNDS);

/**
 * @returns {Promise<boolean>} whether `plain` matches `stored` (hash or legacy plaintext)
 */
const verifyPassword = async (plain, stored) => {
  if (!plain || !stored) return false;
  if (isHashed(stored)) return bcrypt.compare(String(plain), stored);
  // Legacy plaintext comparison (constant-time not critical here; these rows
  // are upgraded to bcrypt on first successful login).
  return String(plain) === String(stored);
};

module.exports = { hashPassword, verifyPassword, isHashed, SALT_ROUNDS };
