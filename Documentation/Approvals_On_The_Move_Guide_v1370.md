# Approvals and updates on the move — Guide (v1370)

Add-on module `mobile_approvals` (module 5 of v1363). PRD `projectprd/v1370_approvals_on_the_move_PRD.md`, plan `projectplan/v1370_approvals_on_the_move_plan.md`.

## What it does

- **Phone approvals.** One phone-first list of everything waiting for the person's decision, oldest first. Each item opens a short summary page with the key facts, **Open full record**, a required justification box and **Approve** / **Reject**. The existing approval pages are unchanged; Phone approvals sits beside them (it is separate from My Approvals, v1343).
- **Seven approval types:** project mandates, change requests, benefits review plans, record sign-offs (record lifecycle), stage gates, timesheets and work authorisations. The Simulator has all of them except mandates and stage gates.
- **Alerts.** When something starts waiting, the approver is told on the channels they chose: phone notification, WhatsApp, SMS, email. The bell in the app always shows it.
- **Reminders.** After N working days (default 2, Saturday and Sunday not counted) the approver gets one reminder. After 2N days the requester is told it is still waiting. This runs once a day at 09:00 in the organisation's time zone (background job `mobile_approvals.remind`).
- **Outcome.** The requester is told the decision by phone notification and email only, never WhatsApp or SMS.
- **No approver.** Mandates and stage gates go to the project executive, else the sponsor. If neither is set, the project manager is told once.
- **Quick update.** From Phone approvals › Quick update: a status update (Green / Amber / Red + a note up to 1000 characters) or a quick issue or risk (title + description). The status update is kept on the project (Status updates page) and the latest one is offered as the start of the next highlight report. A quick issue or risk is saved on hold; the person finishes it on the full form from the hold queue.

## Where people find it

| Page | Who | Where |
|---|---|---|
| Phone approvals | Everyone | Home, beside Notification Preferences — `/platform/phone-approvals` |
| Approval alerts | Everyone | Home, beside Notification Preferences — `/platform/approval-alerts` |
| Status updates | Project team | Reports, after Highlight Reports — `/pm/reporting/status-updates` |
| Approvals on the move | PMO admin, account owner | PMO Oversight, beside Field capture — `/pmo/oversight/approvals-on-the-move` |
| Messaging & Approvals | Admin super / system admin | Admin › System — `/system/messaging-approvals` |

The menus show only when the organisation has the module (Admin › System › Modules).

## WhatsApp and SMS — what each person sees

- WhatsApp and SMS carry only the type, the reference, the project code and a link — never the title or any record detail. The link opens the phone page; the person signs in as usual.
- Someone who opens a link that is not for them is told so and sees nothing about the record.
- Deciding always needs the sign-in and a written justification. Nobody decides by replying to a message.

## Switching WhatsApp and SMS on

1. **Admin:** System › Messaging & Approvals › Provider — set the WhatsApp sender and / or the SMS sender, the approved WhatsApp template ids, and the delivery status address. Leave **Test mode** on until everything below is ready.
2. **PMO admin:** PMO › Approvals on the move — switch WhatsApp and SMS on and accept the notice. Set the reminder days if the organisation wants a different number.
3. **Each person:** Approval alerts — enter their mobile number with its country code, type the one-time code they receive, tick the consent box and choose WhatsApp and / or SMS. Removing the number or switching a channel off withdraws consent.

If WhatsApp fails, the message falls back to SMS once, if the person consented to SMS.

## Monthly allowance

- WhatsApp and SMS count against a monthly allowance per organisation: the plan's allowance (Admin › System › Modules › Approvals on the move, `monthly_allowance`) plus any top-ups for the month. Phone notifications and email are not counted.
- PMO admins are told at 80% and at 100%. At 100%, WhatsApp and SMS pause until next month; phone notifications and email carry on.
- **Top-up:** Admin › System › Messaging & Approvals › Usage & top-ups — choose the organisation, the number of messages and a reason. It applies to the current month only and is audited.

## Owner setup (one time)

### Twilio

1. Create the Twilio account. Keep the **Account SID** and **Auth Token**.
2. **WhatsApp:** register a WhatsApp business sender. Create and get approved three message templates (Content API, ids start `HX`):
   - *Approval waiting* — variables: `{{1}}` type, `{{2}}` reference, `{{3}}` project code, `{{4}}` full link (SITE_URL + page).
   - *Reminder* — same variables.
   - *Number code* — variable `{{1}}` the six-digit code.
   Until the templates are approved, leave the template ids empty: messages go as plain text, which WhatsApp accepts only inside a 24-hour conversation window.
3. **SMS:** buy a number, or use a sender name / messaging service id where the destination country allows it.
4. Put the sender ids and template ids in Admin › Messaging & Approvals › Provider.

### Phone notifications (web push)

Generate a VAPID key pair once (for example `npx web-push generate-vapid-keys`). The public key is the one the app already uses for push subscriptions (`VITE_VAPID_PUBLIC_KEY`); both apps and the worker must use the same pair.

### Edge Function secrets and deploy

```bash
supabase secrets set TWILIO_ACCOUNT_SID=... TWILIO_AUTH_TOKEN=...
supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:approvals@company.example
supabase secrets set SITE_URL=https://app.company.example
supabase secrets set MESSAGING_STATUS_URL=https://<project-ref>.supabase.co/functions/v1/messaging-status
supabase functions deploy background-job-worker
supabase functions deploy messaging-status --no-verify-jwt
```

- `SITE_URL` is the Platform address; links in messages are `SITE_URL` + the page path.
- `MESSAGING_STATUS_URL` must be exactly the address Twilio calls (the same as the Provider tab's delivery status address), because the Twilio signature is checked against it.
- `messaging-status` is deployed without the sign-in check because Twilio calls it; it accepts only requests with a valid Twilio signature.
- With no Twilio secrets, or with Test mode on, messages are recorded with status **test** and nothing is sent.

## iPhone and iPad

Phone notifications on iPhone and iPad work only after the person adds Nidus to the Home Screen (Share › Add to Home Screen) and opens it from there. Approval alerts shows this note.

## Simulator

Nothing leaves Nidus. Every phone notification, WhatsApp, SMS and email the real system would send lands in **Phone preview**, with working links. The one-time number code is shown on screen. No allowance is used. A quick issue or risk goes straight onto the practice register (the Simulator has no hold queue for practice risks and issues).

## Technical notes

- SQL: v1717 tables, v1718 inbox / item / decide / contacts / codes / settings / sending, v1719 source triggers, reminders and sender support, v1720 status updates and quick drafts, v1721 menus and placements, v1722 field help, v1723 tests (rolled back). Admin v288.
- Every table has row-level security on and no client grants; Platform and Simulator use the `mobile_approvals_*` / `project_status_update_*` SECURITY DEFINER functions.
- Triggers on the source tables call `ma_process`, which tells the approver once per request and records an `open:` marker; the reminder job reads those markers. "Told once" markers live in `public.background_job_markers`.
- Background jobs: `mobile_approvals.remind` (SQL), `mobile_approvals.message` (WhatsApp / SMS through Twilio), `mobile_approvals.push` (web push), `mobile_approvals.email`.
- Phone numbers are kept in E.164 form; codes are stored hashed, expire after 10 minutes and allow 5 tries; at most 5 codes an hour.
