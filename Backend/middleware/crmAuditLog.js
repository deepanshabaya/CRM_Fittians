const { query } = require('../config/db');

// Intercept all CRM mutations and write to crm_audit_log.
// Non-blocking: the log INSERT never delays or fails the actual response.
function crmAuditLog(req, res, next) {
  if (!['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) return next();

  const origJson = res.json.bind(res);
  res.json = function (body) {
    // Derive resource type from path: /api/crm/<type>/...
    const pathParts = (req.originalUrl || '').replace('/api/crm/', '').split('?')[0].split('/');
    const resourceType = pathParts[0] || 'unknown';

    // Best-effort resource ID: from response body or URL params
    const resourceId =
      body?.id              ??
      body?.client?.id      ??
      body?.deleted?.id     ??
      body?.report_id       ??
      body?.payment_id      ??
      body?.expense_id      ??
      body?.feedback_id     ??
      body?.payout_id       ??
      (req.params?.id ? +req.params.id : null) ??
      null;

    const userId = req.user?.id ?? null;
    const ip     = req.ip ?? req.socket?.remoteAddress ?? null;

    if (userId) {
      query(
        `INSERT INTO crm_audit_log (user_id, method, path, resource_type, resource_id, status_code, ip_address)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [userId, req.method, req.originalUrl.split('?')[0], resourceType,
         resourceId, res.statusCode, ip]
      ).catch(() => {}); // never propagate audit failures to the caller
    }

    return origJson(body);
  };

  next();
}

module.exports = { crmAuditLog };
