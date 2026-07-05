const jwt = require('jsonwebtoken');
const { validationResult } = require('express-validator');
const { findUserByEmail } = require('../models/userModel');
const { query } = require('../config/db');
const { verifyPassword, isHashed, hashPassword } = require('../utils/password');

// Normalize emails so lookups are case/whitespace-insensitive and stored
// consistently. Pairs with the case-insensitive lookup in findUserByEmail.
const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

const generateToken = (payload) => {
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '7d' });
};

// ────────────────────────────────────────────────────────────
// POST /api/auth/login
//
// CRM login — same `users` table as the main fitness app, but this service
// only cares about issuing a token; CRM role/permissions are resolved
// separately by GET /api/crm/me (see crmUsersController.getMe) via the
// crm_user_roles table.
// ────────────────────────────────────────────────────────────
const login = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { password } = req.body;
    const email = normalizeEmail(req.body.email);

    const user = await findUserByEmail(email);
    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials — user not found' });
    }

    if (!user.password) {
      return res.status(401).json({
        message: 'Account not set up yet. Please register in the main app to set your password.',
      });
    }

    const isMatch = await verifyPassword(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid credentials — wrong password' });
    }

    // Transparent upgrade: if the stored value was legacy plaintext, replace it
    // with a bcrypt hash now that we've verified it. One-time per user.
    if (!isHashed(user.password)) {
      try {
        const hashed = await hashPassword(password);
        await query('UPDATE users SET password = $1 WHERE id = $2', [hashed, user.id]);
      } catch (rehashErr) {
        console.error('[auth] password re-hash failed for user', user.id, rehashErr.message);
      }
    }

    const tokenPayload = {
      id: user.id,
      email: user.email,
      role: user.role,
    };

    const token = generateToken(tokenPayload);

    return res.json({
      token,
      user: tokenPayload,
    });
  } catch (err) {
    next(err);
  }
};

module.exports = { login };
