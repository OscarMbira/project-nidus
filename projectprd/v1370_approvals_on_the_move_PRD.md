# v1370 — Approvals and updates on the move (PRD)

**Programme:** v1363 differentiator modules, module 5 · **Module code:** `mobile_approvals` · **Status:** Agreed 2026-12-31 (decisions M1–M16) · **Date:** 2026-12-31

Apps (programme D4): Platform and Simulator. In Simulator, the WhatsApp / SMS channel is a practice version: an in-app phone preview, with no outside service contacted. Planner is not in scope. Admin holds the system-wide provider settings and the message allowances (D7), reason required, audited.

---

## a) Problem statement

Approvals stall when the sponsor or approver is away from a desk. Managers in our target markets live in WhatsApp, not email. Today an approver must sign in on a computer, find the right page for each kind of approval and decide there:

- **Approvals are spread over separate pages.** Mandates, change requests and benefits review plans each have their own approval page. `unified_approvals_v` (SQL v964a/b) lists them together, but read-only — approve and reject stay on each page. Record lifecycle sign-offs (`record_authorisation_requests`, rule 53), stage gate reviews (`stage_gate_reviews`), timesheet approvals and work authorisations are separate again.
- **The phone has no approval page.** Most pages work on a phone (PWA), but they are not designed for one quick decision.
- **Phone notifications are half built.** Devices can sign up for phone notifications (`push_subscriptions`, SQL v353, `PushNotificationToggle`), but nothing sends a notification today, and no VAPID key is configured.
- **No WhatsApp or SMS.** No message provider is connected, and no code exists for one.
- **Quick updates need the full form.** A project manager cannot give a short status update (progress, a note, a new issue) from a phone without opening the full form.

## b) Solution

One module, `mobile_approvals`, switched off by default behind its feature flag (programme D6). Every part checks access and the plan (D7).

1. **My approvals page.** A routed, phone-first page lists everything waiting for the signed-in person across all seven approval types (M1), oldest first. Each item opens a short summary with "Open full record", a required justification (rule 53) and Approve / Reject (M14). A decision goes through the same server rules as that type's existing page, so approval chains, lifecycle effects and audit history are unchanged.
2. **Being told a decision is waiting.** When an approval starts waiting for someone, they are told on the channels they chose: phone notification, WhatsApp, SMS and email (M3). SMS covers a failed WhatsApp message. Each message links to that item on My approvals; the link holds only the reference, and the person signs in normally (M2, M12). WhatsApp / SMS text carries only type, reference and project code (M6).
3. **Consent and numbers.** A PMO admin switches WhatsApp / SMS on for the organisation and accepts the provider notice. Each person adds a mobile number, confirms it with a one-time code and gives their own consent (M5).
4. **Sending.** Messages are queued and sent by the background-job catalogue (rule 80) through a provider-neutral connector, with Twilio first (M4). Phone notifications get the missing sender (VAPID keys plus a web push handler). Email reuses `email.send`. Every channel sends at once; there are no quiet hours (M11).
5. **Allowance.** Each WhatsApp or SMS message counts as one against the organisation's monthly allowance from its plan. At 100%, WhatsApp / SMS pauses for the rest of the month and phone notification + email carry on. The PMO admin is warned at 80% and 100%, and the owner can add a top-up in Admin (M7).
6. **Reminders and outcomes.** After N working days without a decision (organisation setting, default 2, system default in Admin), the approver gets one reminder. After N more, the requester is told it is still waiting (M10). When a decision is made, the requester is told the outcome by phone notification and email only (M15).
7. **Quick updates.** The phone page offers (a) a project status update — RAG plus a short note, saved in a new light status-update record, shown as a history and used as the starting point for the next highlight report (M8, M9); and (b) a quick issue or risk with the essential fields only, finished later on the full form.
8. **Simulator.** Everything works on practice projects, but nothing leaves Nidus: all four channels land in an in-app phone preview, the confirmation code shows on screen, and no allowance is used (M13).
9. **Admin.** System › Messaging (provider settings; secrets stay in Edge Function secrets, never in the database), the plan allowance grid, top-ups and the reminder default. Reason required, audited.

## c) User stories

1. As an approver, I can open My approvals on my phone and see every approval waiting for me — mandates, change requests, benefits review plans, record lifecycle sign-offs, stage gate reviews, timesheets and work authorisations — oldest first.
2. As an approver, I can open one item and see its reference, title, project, requester, request date and the key facts for that type, without loading the full form.
3. As an approver, I can open the full record from the summary.
4. As an approver, I cannot approve or reject until I have written a justification; whitespace alone does not count (rule 53).
5. As an approver, my decision from the phone has exactly the same effect, chain progression and audit history as the same decision on the existing page.
6. As an approver, an item I or someone else has already decided disappears from my list, and opening its old link says it is already decided.
7. As a person, I can choose which of phone notification, WhatsApp, SMS and email tell me about waiting approvals.
8. As a person, I can add my mobile number, confirm it with a one-time code and give consent before any WhatsApp / SMS is sent to me; I can withdraw consent at any time.
9. As a PMO admin, I can switch WhatsApp / SMS on or off for my organisation, and switching it on requires accepting the provider notice.
10. As an approver, a WhatsApp / SMS message shows only the approval type, reference, project code and a link — no title, amounts or names.
11. As an approver, a phone notification or email may also show the record's title.
12. As an approver, tapping the link asks me to sign in if I am not signed in, and never signs me in by itself.
13. As someone who is not the approver, opening a forwarded link shows that the item is not for me and reveals nothing about the record.
14. As an approver who chose WhatsApp, I get an SMS instead when the WhatsApp message fails and I have also confirmed SMS.
15. As a PMO admin, I am warned when the organisation has used 80% and then 100% of its monthly WhatsApp / SMS allowance.
16. As an approver, when the allowance is used up I am still told by phone notification and email.
17. As the owner, I can add a top-up for one organisation in Admin with a reason, and it is audited.
18. As the owner, I can set each plan's monthly allowance and the provider settings in Admin.
19. As an approver, I get one reminder after N working days without a decision; N is my organisation's setting (default 2).
20. As a requester, I am told after N more working days that my approval is still waiting.
21. As a requester, I am told the outcome by phone notification and email when my approval is decided, wherever it was decided.
22. As a PMO admin, I can set my organisation's reminder days; Admin holds the system default.
23. As a project manager, I can post a project status update (RAG + short note) from my phone, and see the history of status updates on the project.
24. As a project manager, starting a highlight report offers my latest status update as its starting point.
25. As a project manager, I can raise an issue or a risk from my phone with only the essential fields and finish it later on the full form.
26. As a Simulator learner, I see every message the real system would send in the in-app phone preview, with a working link, and nothing is sent outside Nidus.
27. As a Simulator learner, confirming my number shows the code on screen and uses no allowance.
28. As anyone in an organisation without the module (flag off, plan not included), I see no My approvals menu, no channel settings and no quick updates, and the server functions refuse.
29. As a person in another organisation, I can never see or decide another organisation's approvals, numbers, messages or status updates (rule 81).
30. As the owner, a message that fails to send is retried by the job catalogue and, if it keeps failing, is shown in Admin's background jobs, with no duplicate message sent (dedupe key).

## d) Implementation decisions

| # | Decision | Answer |
|---|---|---|
| M1 | Which approvals are in scope | All seven: mandates, change requests, benefits review plans, record lifecycle sign-offs, stage gate reviews, timesheets, work authorisations (owner 2026-12-31) |
| M2 | How a decision is made from a message | The WhatsApp / SMS message links to a phone approval page in Nidus. The person signs in there, writes the required justification (rule 53) and approves or rejects. No reply-to-decide (owner 2026-12-31). |
| M3 | Channels | Four: phone notification (web push), WhatsApp, SMS and email. Each person chooses theirs. SMS is also the fallback when a WhatsApp message fails (owner 2026-12-31). |
| M4 | Message provider | A provider-neutral connector. Twilio is the first provider, for both WhatsApp and SMS. Admin holds the provider settings (owner 2026-12-31). |
| M5 | Consent for WhatsApp / SMS | Two steps. A PMO admin switches WhatsApp / SMS on for the organisation and accepts a notice that short messages pass through the provider. Each person then adds their mobile number, confirms it with a one-time code and gives their own consent; they can switch it off at any time. Phone notifications and email need only the person's own choice (owner 2026-12-31). |
| M6 | What a WhatsApp / SMS message says | Only the approval type, its reference and the project code, plus the link. For example: "Nidus: change request CR-0042 (PRJ-0007) needs your decision. Open: <link>". No titles, amounts, names or justification. Phone notifications and email may also show the title (owner 2026-12-31). |
| M7 | When the monthly WhatsApp / SMS allowance runs out | WhatsApp / SMS pauses until the next month; requests still go by phone notification and email. The PMO admin is warned at 80% and 100%. The owner can add a top-up in Admin (reason required, audited). Each WhatsApp or SMS message counts as one (owner 2026-12-31). |
| M8 | Quick updates from the phone page | Two quick forms: (a) project status update — overall RAG plus a short note; (b) raise an issue or risk with only the essential fields, finished later on the computer. No updates by replying in WhatsApp (owner 2026-12-31). |
| M9 | Where a status update is saved | A new light status update record per project: RAG, note, who and when. It shows as a history on the project and is offered as the starting point for the next highlight report (owner 2026-12-31). |
| M10 | Chasing waiting approvals | One setting per organisation, default 2 working days; the PMO admin sets it, and Admin holds the system default. After that many working days without a decision, the approver gets one reminder on their chosen channels. After the same again, the requester is told the approval is still waiting. Runs as a background job (rule 80); reminders count against the allowance (owner 2026-12-31). |
| M11 | Quiet hours | None. Every channel sends at once (owner 2026-12-31). |
| M12 | How a message link signs the person in | The link holds only the approval's reference. The person signs in normally (an existing session or a normal sign-in); there are no auto-sign-in links. If the signed-in person is not the approver, the page says so and shows nothing of the record (owner 2026-12-31). |
| M13 | Simulator practice version | Nothing leaves Nidus. All four channels land in an in-app phone preview (a phone-shaped inbox) with the same text and link a real message would have. The number-confirmation code is shown on screen, and no allowance is used. The phone approval page, quick updates and reminders work as in Platform, on practice projects (owner 2026-12-31). |
| M14 | What the approver sees | One "My approvals" page, phone-first but also fine on a computer. It lists everything waiting for this person across all seven types, oldest first. Each item opens a short summary: reference, title, project, who asked and when, and the key facts for that type. Below it come "Open full record", the justification box and Approve / Reject. The existing approval pages are unchanged (owner 2026-12-31). |
| M15 | Telling the requester the outcome | When an approval is decided, from either the phone page or an existing page, the requester gets one outcome message by phone notification and email only, never WhatsApp / SMS (owner 2026-12-31). |
| M16 | Who approves mandates and stage gate reviews (neither records an approver today) | The project's executive (`executive_user_id`), or the sponsor (`sponsor_user_id`) when there is no executive. If neither is set, the item waits on the existing page as today and the project manager is told once that no approver is set. Existing pages unchanged (owner 2026-12-31, while planning). |

## e) Testing decisions

- **SQL tests (rolled back):** for each of the seven types — who appears as the approver, deciding through the common function matches the existing page's effect, justification required, an already-decided item refuses. Plus tenant isolation, flag / plan refusal, allowance counting and pause, top-up, reminder timing in working days, consent required before WhatsApp / SMS queueing, and minimal message text.
- **Unit tests:** the provider connector (Twilio request shape, failure → SMS fallback, retry vs give-up), the web push handler, message text builders (WhatsApp / SMS never contain a title), the My approvals and quick-update pages, and the Simulator phone preview.
- **End-to-end:** Programme D5: tests first; one end-to-end test (MA-01) in Chromium, Firefox and Edge, run on its own with the module switched on. MA-01: a requester raises a change request → the approver sees it on My approvals at phone size → rejects without justification (blocked) → approves with justification → the requester's outcome is recorded → the provider connector runs in test mode (no real message) and the WhatsApp text is checked → a phone status update and a quick risk are saved → Simulator phone preview shows the message.
- **Real provider:** one manual check by the owner with the Twilio sandbox before the module is switched on.

## f) Out of scope

- Deciding or updating by replying in WhatsApp / SMS (M2, M8).
- Quiet hours (M11).
- Outcome messages by WhatsApp / SMS (M15).
- Other providers than Twilio (the connector allows them later).
- Native phone apps; the phone page is part of the PWA.
- Changes to the existing approval pages or approval chains.
- Planner (programme D4).
- Pricing of plans and allowances (decided before launch, D7).
- Buying the Twilio account, WhatsApp sender registration and template approval (owner actions).

## g) Further notes

- **Facts found in the codebase (2026-12-31):**
  - `unified_approvals_v` covers mandate, change request and benefits review plan approvals, in both `public` and `sim`.
  - Live tables: `record_authorisation_requests`, `stage_gate_reviews`, `timesheet_approvals`, `work_authorisations`, `mandate_approvals`, `benefits_review_plan_approvals`, `change_requests`.
  - `public.push_subscriptions` exists (SQL v353), and both apps have a `pushNotificationService.js`. There is no sender, and `VITE_VAPID_PUBLIC_KEY` is not set.
  - `notification_preferences` (v645 / v963p) exists in both schemas.
  - The background-job catalogue (rule 80) has `email.send` and `notifications.digest_send` handlers.
- **Owner actions before switching on:** Twilio account; a WhatsApp sender approved by Meta; approved WhatsApp message templates (waiting, reminder, number code); an SMS-capable number or sender ID per target country; VAPID keys for phone notifications (public key in the app environment, private key as an Edge Function secret).
- WhatsApp requires pre-approved templates for messages a business starts. The fixed minimal text (M6) makes the templates simple: type, reference, project code and link are the only variables.
- Phone notifications on an iPhone work only when Nidus is added to the Home Screen (iOS 16.4+). The guide must say so; email and WhatsApp / SMS cover the rest.
- The light status-update table, number / consent store, message log and allowance ledger are new tables: RLS (rule 81), `database_tables` rows, Planner wall re-run, and Admin ID generation for the status update reference.
