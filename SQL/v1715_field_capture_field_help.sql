-- =============================================================================
-- v1715 — v1369 Offline site & field capture — field help (rule 76)
--   The "Photos" field on the 7 field registers, the offline task update (progress note + photos),
--   the Offline & sync page (add a project, photos on Wi-Fi only, practise offline), and the PMO
--   Field capture page (organisation limits, register switches).
--   The pages are shared (packages/ui/src/fieldCapture) and use the public keys in Platform, Simulator
--   and Planner; Simulator copies of the register-form keys are added as aliases for completeness.
--   Existing rows reused: public.local_register_records.title|description|status, public.tasks.status_id,
--   public.tasks.percentage_complete.
--   Examples follow rule 77 (role titles, no real names). Idempotent. Run after v1712–v1714.
-- =============================================================================

INSERT INTO public.field_help (help_key, title, purpose, examples, format_notes, extra_notes, module_code)
VALUES
  -- ── Photos field on the field registers ─────────────────────────────────────
  ('register:con_site_diary:photos', 'Photos',
   'Photos of the day on site: progress, weather, deliveries or anything worth showing later. Take them with the camera or pick them from the gallery, and add a caption to each.',
   '- The north wall after the morning pour
- Rain standing on the access road at 08:00',
   'Up to the organisation''s limit per field (usually 10). Photos are made smaller on the phone before they upload.',
   'With no signal the photos stay on the phone and upload with the record when the signal returns.', 'field_capture'),
  ('register:con_site_inspections:photos', 'Photos',
   'Photos that support what the inspection found: the area inspected, a defect, or work that passed.',
   '- Close-up of the cracked kerb at the site entrance
- Scaffold tag showing this week''s check',
   'Up to the organisation''s limit per field (usually 10). Photos are made smaller on the phone before they upload.',
   'With no signal the photos stay on the phone and upload with the record when the signal returns.', 'field_capture'),
  ('register:con_safety_inspections:photos', 'Photos',
   'Photos of the safety points checked: hazards found, barriers, signs or equipment.',
   '- Missing edge protection on level 2
- Fire extinguisher by the site office, checked and in date',
   'Up to the organisation''s limit per field (usually 10). Photos are made smaller on the phone before they upload.',
   'With no signal the photos stay on the phone and upload with the record when the signal returns.', 'field_capture'),
  ('register:con_quality_inspections:photos', 'Photos',
   'Photos that show the quality of the work inspected, good or not.',
   '- Finish of the plastered wall in room 4
- Tape measure showing the gap at the door frame',
   'Up to the organisation''s limit per field (usually 10). Photos are made smaller on the phone before they upload.',
   'With no signal the photos stay on the phone and upload with the record when the signal returns.', 'field_capture'),
  ('register:con_snag_punch_list:photos', 'Photos',
   'Photos of the snag, so whoever fixes it can find it and see what is wrong.',
   '- Chipped tile beside the lift on the ground floor
- Socket cover missing in meeting room 2',
   'Up to the organisation''s limit per field (usually 10). Photos are made smaller on the phone before they upload.',
   'Take another photo after the fix and add it to the same record.', 'field_capture'),
  ('register:con_hse_incidents:photos', 'Photos',
   'Photos of the scene, taken once it is safe: the area, equipment involved and any damage. Do not photograph injured people.',
   '- The ladder that slipped, where it fell
- Spill on the loading bay floor before clean-up',
   'Up to the organisation''s limit per field (usually 10). Photos are made smaller on the phone before they upload.',
   'With no signal the photos stay on the phone and upload with the record when the signal returns.', 'field_capture'),
  ('register:safety_incidents:photos', 'Photos',
   'Photos of the scene, taken once it is safe: the area, equipment involved and any damage. Do not photograph injured people.',
   '- The trailing cable by the reception desk
- Damaged guard rail on the stairwell',
   'Up to the organisation''s limit per field (usually 10). Photos are made smaller on the phone before they upload.',
   'With no signal the photos stay on the phone and upload with the record when the signal returns.', 'field_capture'),

  -- ── Offline task update ─────────────────────────────────────────────────────
  ('public.task_progress_notes.note', 'Progress note',
   'A short note on where this task stands, saved with your status and % complete. The project manager sees it on the task.',
   '- Footings poured for bays 1 to 3; bay 4 waits for the pump
- Cabling done on floor 2, testing tomorrow',
   NULL, 'Optional. Works without a signal; it syncs when the signal returns.', 'field_capture'),
  ('public.task_progress_notes.photos', 'Photos',
   'Photos that show the progress on this task. They are kept with the progress note.',
   '- The finished first-floor slab
- Materials delivered for the next stage',
   'Up to the organisation''s limit (usually 10). Photos are made smaller on the phone before they upload.',
   NULL, 'field_capture'),

  -- ── Offline & sync page ─────────────────────────────────────────────────────
  ('public.field_capture_offline_projects.project_id', 'Add a project',
   'Choose a project to keep on this device, so you can capture records and update your tasks there without a signal. Do this while you still have a connection.',
   '- The site you will visit tomorrow
- A project in an area with poor coverage',
   NULL, 'The organisation sets how many projects one device can keep (usually 5).', 'field_capture'),
  ('public.field_capture_meta.wifi_only', 'Photos on Wi-Fi only',
   'When on, records sync over mobile data but photos wait until the device is on Wi-Fi, to save data.',
   '- On for a phone with a small data allowance
- Off when you need photos in the office straight away',
   NULL, 'Where the browser cannot tell the connection type (for example on iPhone), photos wait until you press Sync now.', 'field_capture'),
  ('public.field_capture_meta.practise_offline', 'Practise offline',
   'Makes the Simulator behave as if there were no signal, so you can practise capturing records offline and then syncing. Turn it off to sync.',
   '- Capture a site diary entry, then turn it off and watch it sync
- Change a record, press Try a clash, then turn it off to resolve the clash',
   NULL, NULL, 'field_capture'),

  -- ── PMO › Field capture › Settings ──────────────────────────────────────────
  ('public.field_capture_settings.max_offline_projects', 'Projects per device',
   'How many projects one person can keep on one device for working offline. More projects use more of the device''s storage.',
   '- 5 for most site teams
- 2 for teams using older phones',
   NULL, NULL, 'field_capture'),
  ('public.field_capture_settings.pack_window_days', 'Closed records kept for (days)',
   'Open records are always kept on the device. Closed records are kept only if they changed within this many days.',
   '- 90 days to see last quarter''s closed snags on site
- 30 days to keep the offline copy small',
   NULL, NULL, 'field_capture'),
  ('public.field_capture_settings.storage_cap_mb', 'Storage per device (MB)',
   'The most offline data and waiting photos one device keeps. At 80% people are told to sync; when it is full new photos wait until the device syncs.',
   '- 500 MB for most phones
- 1000 MB for tablets used all day on site',
   NULL, NULL, 'field_capture'),
  ('public.field_capture_settings.photos_per_field', 'Photos per field',
   'The most photos one Photos field can hold on a record.',
   '- 10 for inspections
- 5 to keep records quick to sync',
   NULL, NULL, 'field_capture'),
  ('public.field_capture_settings.photos_per_record', 'Photos per record',
   'The most photos one record can hold across all its Photos fields.',
   '- 20 for most registers
- 40 for detailed snag surveys',
   NULL, 'Should be at least the number of photos per field.', 'field_capture'),
  ('public.field_capture_settings.photo_long_side_px', 'Photo long side (pixels)',
   'Photos are made smaller on the phone before they upload, so the longest side is no more than this. Smaller photos sync faster and use less data.',
   '- 1600 pixels: clear enough to read a label
- 2400 pixels for fine detail such as cracks',
   NULL, NULL, 'field_capture'),
  ('public.field_capture_settings.clear_after_days', 'Clear unused devices after (days)',
   'If a device has not been opened for this many days, its offline copy is cleared the next time it opens. Changes that have not synced are kept.',
   '- 30 days for shared site tablets
- 60 days for personal phones',
   NULL, NULL, 'field_capture'),

  -- ── PMO › Field capture › Registers ─────────────────────────────────────────
  ('public.field_capture_register_settings.works_offline', 'Works offline',
   'When on, this register''s records are kept on the devices of people who take its projects offline, and they can add and change records without a signal.',
   '- On for site diaries and inspections
- Off for registers only used in the office',
   NULL, NULL, 'field_capture'),
  ('public.field_capture_register_settings.record_location', 'Records the location',
   'When on, the device''s location is saved with each record and photo, if the person allows it. It shows as a map link on the record''s Audit tab.',
   '- On for snags and incidents, to find the spot again
- Off for toolbox talks held in the site office',
   NULL, 'Nobody is tracked: the location is read only at the moment of saving.', 'field_capture')
ON CONFLICT (help_key, form_key, locale) DO UPDATE SET
  title = EXCLUDED.title,
  purpose = EXCLUDED.purpose,
  examples = EXCLUDED.examples,
  format_notes = EXCLUDED.format_notes,
  extra_notes = EXCLUDED.extra_notes,
  module_code = EXCLUDED.module_code,
  is_active = TRUE,
  updated_at = NOW();

-- Simulator copies of the shared keys (the shared pages use the public keys; aliases keep sim.* lookups working).
INSERT INTO public.field_help_aliases (alias_key, help_key)
VALUES
  ('sim.task_progress_notes.note',                      'public.task_progress_notes.note'),
  ('sim.task_progress_notes.photos',                    'public.task_progress_notes.photos'),
  ('sim.field_capture_offline_projects.project_id',     'public.field_capture_offline_projects.project_id'),
  ('sim.field_capture_meta.wifi_only',                  'public.field_capture_meta.wifi_only'),
  ('sim.field_capture_meta.practise_offline',           'public.field_capture_meta.practise_offline')
ON CONFLICT (alias_key) DO UPDATE SET help_key = EXCLUDED.help_key;

DO $$ BEGIN RAISE NOTICE 'v1715_field_capture_field_help.sql completed'; END $$;
