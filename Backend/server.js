const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');

dotenv.config();

const { errorHandler } = require('./middleware/errorHandler');
const authRoutes = require('./routes/authRoutes');
const crmRoutes = require('./routes/crmRoutes');
const crmUsersRoutes = require('./routes/crmUsersRoutes');
const crmAssessmentRoutes = require('./routes/crmAssessmentRoutes');
const crmReportRoutes = require('./routes/crmReportRoutes');
const crmSocietyRevenueRoutes = require('./routes/crmSocietyRevenueRoutes');
const crmAnalyticsRoutes = require('./routes/crmAnalyticsRoutes');
const { crmAuditLog } = require('./middleware/crmAuditLog');

const app = express();

app.set('trust proxy', 1);

// ── Security headers ─────────────────────────────────────────────────────────
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.removeHeader('X-Powered-By');
  next();
});

// CORS — permissive by default; the CRM frontend is a static HTML tool
// opened directly in the browser (file:// or a local static server).
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/auth', authRoutes);

// CRM routes — business-suite endpoints.
// crmAuditLog middleware is injected per-router for mutation tracking.
// crmAnalyticsRoutes already mounts it internally; the others get it here.
app.use('/api/crm', crmAuditLog, crmRoutes);
app.use('/api/crm', crmAuditLog, crmUsersRoutes);          // /me, /users, /roles
app.use('/api/crm', crmAuditLog, crmAssessmentRoutes);     // /assessments
app.use('/api/crm', crmAuditLog, crmReportRoutes);         // /reports, /feedback
app.use('/api/crm', crmAuditLog, crmSocietyRevenueRoutes); // /revenue-societies, /revenue-payouts
app.use('/api/crm', crmAnalyticsRoutes);                   // /analytics/*, /expenses (audit inside)

app.use(errorHandler);

const PORT = Number(process.env.PORT) || 4000;
const HOST = '0.0.0.0';

app.listen(PORT, HOST, () => {
  console.log(`CRM backend running on ${HOST}:${PORT} (${process.env.NODE_ENV || 'development'})`);
});
