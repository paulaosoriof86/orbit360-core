'use strict';

module.exports = Object.assign(
  {},
  require('./user-onboarding'),
  require('./tenant-domain-config'),
  require('./assignable-advisor-roster'),
  require('./tenant-branding'),
  require('./ops-leads-domain'),
  require('./product-ops-leads-domain'),
  require('./ops-advisor-inbox'),
  require('./notification-outbox-processor'),
  require('./cobros-reconciliation-domain'),
  require('./product-operational-domain'),
  require('./product-insurer-credentials'),
  require('./recurring-insurance-import'),
  require('./index'),
  require('./bank-accounts'),
  require('./document-drive-domain'),
  require('./greenapi-firebase-bridge'),
  require('./make-lead-ingress-bridge'),
  require('./marketing-calendar-domain')
);
