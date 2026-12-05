# Bulk import census (v1361 Slice 0 / 7)

| Flow | Location | Legend (rule 71) | Mapping AI | Migration Centre adapter | Adoption |
|------|----------|------------------|------------|--------------------------|----------|
| Contacts | Platform `ProjectContactsBulkUploadPage` | Yes | Yes | `contacts` | Keep page; engine step available |
| Stakeholders | Platform `StakeholderImportModal` | CSV dictionary | Yes | `stakeholders` | Keep modal; engine step available |
| Governance members | Platform bulk upload pages | Yes | No | `governance_members` | Keep page; engine step available |
| Tests | Platform + Simulator wizards | Partial | Yes | — (out of first-wave checklist groups but existing) | Unchanged |
| Schedule exchange | `@nidus/planning` ScheduleExchangeScreen | Yes | Platform/Sim | `schedule_tasks` (+ link to exchange) | Lite adapter + link to full exchange |
| EEF / OPA / Templates / RFP / Quality / Forms | Various | Varies | No | Not first wave | Unchanged |
| Risks / Issues / Changes / Assumptions / Constraints | None before v1361 | Via engine templates | Via engine | Yes | **New via Migration Centre** |
| Documents + zip | None before v1361 | Via engine | — | `documents` + zip match | **New** |
| Charter/Brief, Mandate, Business Case fill | Forms + Migration Centre | N/A (single record) | FillFromFile | `charter_brief`, `mandate`, `business_case` | **New (D11)** |
