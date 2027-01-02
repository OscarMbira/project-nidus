/**
 * v1352 — handler registry: catalogue job code → handler module (rule 80). One file per code, named
 * <code>.js. scripts/check-background-jobs.mjs fails when a catalogue handler job has no file here.
 */
import * as aiEmbed from './ai.embed.js'
import * as draftsExpire from './drafts.expire.js'
import * as testersMoratoriumExpiry from './testers.moratorium_expiry.js'
import * as systemAlertEmail from './system.alert_email.js'
import * as reportsHealthSend from './reports.health_send.js'
import * as notificationsDigestSend from './notifications.digest_send.js'
import * as billingOverdueReminders from './billing.overdue_reminders.js'
import * as billingScheduleDue from './billing.schedule_due.js'
import * as emailSend from './email.send.js'
import * as paymentsPendingRecheck from './payments.pending_recheck.js'
import * as storageCleanup from './storage.cleanup.js'
import * as organisationExportBuild from './organisation.export_build.js'
import * as organisationExportExpire from './organisation.export_expire.js'
import * as organisationDeletionNotify from './organisation.deletion_notify.js'
import * as organisationDeletionExecute from './organisation.deletion_execute.js'
import * as webhooksDeliver from './webhooks.deliver.js'
import * as ssoDomainVerify from './sso.domain_verify.js'
import * as importsProcess from './imports.process.js'
import * as mobileApprovalsMessage from './mobile_approvals.message.js'
import * as mobileApprovalsPush from './mobile_approvals.push.js'
import * as mobileApprovalsEmail from './mobile_approvals.email.js'
import * as portalEmail from './portal.email.js'
import * as simTrainingEmail from './sim_training.email.js'
import * as accountingSend from './accounting.send.js'
import * as accountingReadPayments from './accounting.read_payments.js'
import * as accountingReadSpend from './accounting.read_spend.js'
import * as accountingRefresh from './accounting.refresh.js'
import * as trackerSend from './tracker.send.js'
import * as trackerApply from './tracker.apply.js'
import * as trackerCheck from './tracker.check.js'
import * as trackerSyncNow from './tracker.sync_now.js'
import * as trackerHook from './tracker.hook.js'
import * as trackerRenewHooks from './tracker.renew_hooks.js'

export const handlers = {
  'ai.embed': aiEmbed,
  'drafts.expire': draftsExpire,
  'testers.moratorium_expiry': testersMoratoriumExpiry,
  'system.alert_email': systemAlertEmail,
  'reports.health_send': reportsHealthSend,
  'notifications.digest_send': notificationsDigestSend,
  'billing.overdue_reminders': billingOverdueReminders,
  'billing.schedule_due': billingScheduleDue,
  'email.send': emailSend,
  'payments.pending_recheck': paymentsPendingRecheck,
  'storage.cleanup': storageCleanup,
  'organisation.export_build': organisationExportBuild,
  'organisation.export_expire': organisationExportExpire,
  'organisation.deletion_notify': organisationDeletionNotify,
  'organisation.deletion_execute': organisationDeletionExecute,
  'webhooks.deliver': webhooksDeliver,
  'sso.domain_verify': ssoDomainVerify,
  'imports.process': importsProcess,
  'mobile_approvals.message': mobileApprovalsMessage,
  'mobile_approvals.push': mobileApprovalsPush,
  'mobile_approvals.email': mobileApprovalsEmail,
  'portal.email': portalEmail,
  'sim_training.email': simTrainingEmail,
  'accounting.send': accountingSend,
  'accounting.read_payments': accountingReadPayments,
  'accounting.read_spend': accountingReadSpend,
  'accounting.refresh': accountingRefresh,
  'tracker.send': trackerSend,
  'tracker.apply': trackerApply,
  'tracker.check': trackerCheck,
  'tracker.sync_now': trackerSyncNow,
  'tracker.hook': trackerHook,
  'tracker.renew_hooks': trackerRenewHooks,
}
