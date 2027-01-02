# Project Nidus — Core PM & Industry Menu Taxonomy

> **Recommended location:** `Documentation/Core_PM_and_Industry_Menu_Taxonomy.md`
>
> **Purpose:** Functional menu taxonomy for Project Nidus SaaS covering the Generic/Core PM menu and all configured industry packs.
>
> This document does **not** authorise hard-coded sidebar trees. Claude/Cursor must first inspect the current database-driven menu system, routes, modules, permissions, feature entitlements, `CLAUDE.md`, `ROADMAP.md`, `REVIEW.md`, and the approved SaaS industry-provisioning brief.

---

## 1. Architecture Principle

```text
Visible Menu
=
(Core SaaS + Generic PM + Industry Pack + Enabled Features + Organisation Configuration)
∩
Role Permissions
```

Menu visibility is not security. RLS/authorization remains authoritative.

Do not build a separate application per industry. Prefer shared PM capabilities + industry configuration + genuinely industry-specific extensions.

---

## 2. Industry Master List

| Code | Industry |
|---|---|
| FIN | Banking & Financial Services |
| CON | Construction & Engineering |
| ICT | Information Technology |
| HLT | Healthcare |
| GOV | Government & Public Sector |
| TEL | Telecommunications |
| ENR | Energy & Utilities |
| MFG | Manufacturing |
| EDU | Education |
| NGO | NGO / Development |
| RET | Retail |
| GEN | General Project Management |

---

# 3. Generic / Core Project Management Menu

```text
PROJECT MANAGEMENT
│
├── Dashboard
│   ├── Project Health
│   ├── Executive Summary
│   ├── Milestone Summary
│   ├── Schedule Summary
│   ├── Cost Summary
│   ├── RAID Summary
│   ├── Change Summary
│   ├── Quality Summary
│   ├── Testing Summary
│   ├── Resource Summary
│   └── Upcoming Actions
│
├── Project Setup
│   ├── Project Details
│   │   ├── Overview
│   │   ├── Objectives
│   │   ├── Success Criteria
│   │   ├── Classification
│   │   ├── Methodology
│   │   └── Metadata
│   ├── Business Case
│   │   ├── Strategic Rationale
│   │   ├── Expected Benefits
│   │   ├── Options Analysis
│   │   ├── Cost / Benefit
│   │   ├── Assumptions
│   │   └── Approval
│   ├── Project Charter
│   │   ├── (same document as Project Brief — interchangeable name by methodology)
│   │   ├── Purpose
│   │   ├── Scope
│   │   ├── Objectives
│   │   ├── High-Level Milestones
│   │   ├── Constraints
│   │   ├── Assumptions
│   │   └── Approval
│   ├── Project Team (v1088: org-wide Roles & Responsibilities leaf retired — PMO Configuration only)
│   │   ├── Team Members
│   │   │   └── Team change history (v1082 — link from Members tab; not a sidebar leaf)
│   │   ├── Project Roles & Skills (v1084; Team edit Roles tab removed — use this catalog; list + Create page v1085)
│   │   ├── RACI
│   │   ├── Team Structure (v1091; was Organisation Structure)
│   │   ├── Contact Directory
│   │   └── Migration Centre (v1361) → §2 Project Setup
│   │       └── Bulk upload (v1093 — Excel/CSV/JSON; Level-4 action, not a sidebar leaf)
│   ├── Governance
│       ├── Governance Structure
│       │   ├── Bodies / Reporting lines / Decision flow lists (v1095 — Structure tab)
│       │   ├── Reporting lines table From/To/Cadence (v1096)
│       │   ├── Decision flow table Decision/Decided by/Method (v1097)
│       │   ├── Governance charts gallery upload/paste (v1098 — Overview)
│       │   ├── PMO Oversight arrangements list (v1095 — tab; MultiLineList)
│       │   └── Escalation steps table Level/Whom/Timeframe (v1096 — Whom from bodies/members/roles)
│       ├── Steering Committee
│       │   └── Bulk member upload (v1099 — multi-line email/phone; end_date v1100)
│       ├── Project Board
│       │   └── Bulk member upload (v1099; end_date v1100)
│       ├── PMO Oversight
│       ├── Escalation Path
│       └── Governance Framework (Delegated Authorities under Setup retired v1102 — use PMO Configuration → Authorities; principles MultiLineList + escalation steps table v1103)
│       └── Policies & Compliance — register engine, organisation-wide (v1445 — tabs Details / Scope & Applicability / Requirements & Controls / Review & Attestation / Notes; replaces the v687 form)
│   ├── Document Signatory (v1067)
│   │   ├── Project-scope requirements (Project Manager, editable)
│   │   ├── Team-scope requirements (per team led, editable by that team's lead)
│   │   └── Project-scope summary (read-only, shown to a team lead who isn't also the PM)
│   ├── Regional & Format Settings
│   ├── Working Days & Holidays
│   └── Environments (v1192 — target environments for test suites)
│   └── Project Settings (v1341 — consolidated sidebar only: sub-menu holding Regional & Format, Working Days & Holidays, Timesheet Settings, Document Signatory, Environments, Risk Categories)
│       └── Industry Modules (v1341 — switch off industry pages a project does not need; /platform/project-setup/industry-modules, Simulator /simulator/practice-projects/industry-modules)
│
├── Scope & Deliverables
│   ├── Scope Statement
│   │   ├── In Scope
│   │   ├── Out of Scope
│   │   ├── Boundaries
│   │   └── Constraints
│   ├── Product Breakdown Structure
│   │   ├── Products
│   │   ├── Deliverables
│   │   ├── Product Descriptions
│   │   └── Acceptance Criteria
│   ├── Work Breakdown Structure
│   │   ├── WBS Hierarchy
│   │   ├── Work Packages
│   │   ├── Control Accounts
│   │   └── WBS Dictionary
│   └── Deliverable Register
│       ├── Planned
│       ├── Submitted
│       ├── Accepted
│       └── Rework / Rejected
│
├── Planning
│   ├── Schedule
│   │   ├── Activity Register
│   │   ├── Plan Sheet (renamed from Gantt, v1265)
│   │   ├── Network / Dependencies
│   │   ├── Critical Path
│   │   ├── Look-Ahead Plan
│   │   ├── Schedule Variance
│   │   ├── Workload (v1239)
│   │   ├── Level resources (v1354) — schedule view, with Levelling proposals
│   │   └── Quantitative analysis (v1355) → §4 Plan & Schedule
│   ├── Milestones
│   │   ├── Milestone Register
│   │   ├── Key Dates
│   │   ├── Forecast
│   │   └── Slippage
│   ├── Dependencies
│   │   ├── Internal
│   │   ├── External
│   │   ├── Owners
│   │   ├── Dates
│   │   └── Escalations
│   ├── Calendars
│   │   ├── Working Days
│   │   └── Public Holidays & Exceptions
│   ├── Baselines
│   │   ├── Scope Baseline
│   │   ├── Schedule Baseline
│   │   ├── Cost Baseline
│   │   ├── Baseline History
│   │   └── Baseline Approval
│   ├── Planning Assumptions
│   └── Scenario Planning
│       ├── Current Plan
│       ├── What-If Scenarios
│       ├── Comparison
│       └── Recommendation
│
├── RAID
│   ├── Risks
│   │   ├── Risk Register
│   │   ├── Risk Categories (v1107 — organisation catalogue; same page as PMO Configuration → Risk Categories)
│   │   ├── Identification
│   │   ├── Assessment
│   │   ├── Response Plans
│   │   ├── Owners
│   │   ├── Residual Risk
│   │   ├── Escalated Risks
│   │   └── Closed Risks
│   ├── Assumptions
│   │   ├── Assumption Register
│   │   ├── Validation
│   │   ├── Owners
│   │   └── Converted Risks / Issues
│   ├── Constraints (v1100)
│   │   ├── Constraints Register
│   │   ├── Categories (Budget / Schedule / Resource / Regulatory / Technical / Other)
│   │   ├── Owners
│   │   └── Due Dates
│   ├── Issues
│   │   ├── Issue Register
│   │   ├── Assessment
│   │   ├── Resolution Plan
│   │   ├── Owners
│   │   ├── Escalations
│   │   └── Closed Issues
│   └── Dependencies
│       ├── Dependency Register
│       ├── Dependency Parties (v1126)
│       ├── Incoming
│       ├── Outgoing
│       ├── Critical
│       └── Escalated
│
├── Stakeholders
│   ├── Stakeholder Register
│   │   ├── Internal
│   │   ├── External
│   │   ├── Roles
│   │   └── Contact Details
│   ├── Engagement Assessment
│   │   ├── Influence
│   │   ├── Interest
│   │   ├── Current Engagement
│   │   ├── Desired Engagement
│   │   └── Engagement Strategy
│   └── Communications
│       ├── Communication Plan
│       ├── Communication formats (v1155 — format and level-of-detail lookup; same page as PMO Configuration → Communication formats)
│       ├── Audience
│       ├── Channels
│       ├── Frequency
│       ├── Calendar
│       └── History
│
├── Change Control
│   ├── Change Requests
│   │   ├── New
│   │   ├── Open
│   │   ├── Approved
│   │   ├── Rejected
│   │   └── Implemented
│   ├── Change Assessment
│   │   ├── Scope Impact
│   │   ├── Schedule Impact
│   │   ├── Cost Impact
│   │   ├── Resource Impact
│   │   ├── Risk Impact
│   │   ├── Quality Impact
│   │   └── Benefits Impact
│   ├── Change Decisions
│   │   ├── Pending
│   │   ├── Approved
│   │   ├── Rejected
│   │   └── Deferred
│   └── Change Implementation
│       ├── Actions
│       ├── Baseline Updates
│       ├── Communication
│       └── Verification
│
├── Resources
│   ├── Resource Plan
│   │   ├── Demand
│   │   ├── Supply
│   │   ├── Skills Requirements
│   │   └── Forecast
│   ├── Assignments
│   │   ├── Project Assignments
│   │   ├── Work Package Assignments
│   │   ├── Role Assignments
│   │   └── Assignment History
│   ├── Capacity
│   │   ├── Level resources (v1354) → §9 Money & Resources
│   │   ├── Availability
│   │   ├── Allocation
│   │   ├── Over-allocation
│   │   └── Forecast
│   └── Timesheets
│       ├── Time Entry & Work Plan (relabelled from "Time Entry", v1187)
│       │   └── Work Plan tab (v1180) — Standard/Overtime/Work Plan tabs on My Timesheets;
│       │       self-service weekly/monthly planned work items, draft/submitted/approved/
│       │       rejected lifecycle, with a Planned-vs-Actual summary when the project is
│       │       flagged Time & Material
│       ├── Approvals
│       │   └── Team Work Plan tab (v1180) — on Team Timesheets, PM/PMO/Team Lead/Team
│       │       Manager review and approve/reject team members' Work Plans
│       ├── Exceptions
│       └── Utilisation
│
├── Cost Management
│   ├── Clients (v1353) → §9 Money & Resources
│   ├── Rate cards (v1353) → §9 Money & Resources
│   ├── Tax codes (v1353) → §9 Money & Resources
│   ├── Client invoices (v1353) → §9 Money & Resources
│   ├── Revenue and margin (v1353) → §9 Money & Resources
│   ├── Budget
│   │   ├── Budget Structure
│   │   ├── Budget Lines
│   │   ├── Approved Budget
│   │   └── Revisions
│   ├── Actuals
│   │   ├── Actual Costs
│   │   ├── Commitments
│   │   ├── Accruals
│   │   └── Transactions
│   ├── Forecast
│   │   ├── Estimate to Complete
│   │   ├── Estimate at Completion
│   │   ├── Variance
│   │   └── History
│   └── Cost Performance
│       ├── Planned vs Actual
│       ├── Variance
│       ├── Trend
│       └── Indicators
│
├── Quality
│   ├── Quality Plan
│   │   ├── Objectives
│   │   ├── Standards
│   │   ├── Criteria
│   │   └── Responsibilities
│   ├── Quality Reviews
│   │   ├── Planned Reviews
│   │   ├── Findings
│   │   ├── Corrective Actions
│   │   └── Closure
│   ├── Acceptance
│   │   ├── Acceptance Criteria
│   │   ├── Acceptance Reviews
│   │   ├── Accepted
│   │   └── Rejected / Rework
│   └── Non-Conformance
│       ├── Register
│       ├── Corrective Action
│       ├── Preventive Action
│       └── Closure
│   ├── Configuration Item Register
│   └── Configuration Item Types (v1218)
│
├── Testing
│   ├── Test Planning
│   │   ├── Test Strategy
│   │   ├── Test Plan
│   │   ├── Test Scope
│   │   ├── Test Cycles
│   │   └── Entry / Exit Criteria
│   ├── Test Cases
│   │   ├── Repository
│   │   ├── Suites
│   │   ├── Preconditions
│   │   ├── Steps
│   │   └── Expected Results
│   ├── Test Execution
│   │   ├── Runs
│   │   ├── Pass
│   │   ├── Fail
│   │   ├── Blocked
│   │   └── Retest
│   ├── Defects
│   │   ├── Defect Register
│   │   ├── Severity / Priority
│   │   ├── Assignment
│   │   ├── Resolution
│   │   ├── Retest
│   │   └── Closure
│   └── Evidence
│       ├── Test Evidence
│       ├── Screenshots
│       ├── Attachments
│       └── History
│
├── Governance
│   ├── Decisions
│   │   ├── Decision Register
│   │   ├── Pending Decisions
│   │   ├── Owners
│   │   └── History
│   ├── Actions
│   │   ├── Action Register
│   │   ├── Open
│   │   ├── Overdue
│   │   └── Closed
│   ├── Approvals
│   │   ├── Pending
│   │   ├── Approved
│   │   ├── Rejected
│   │   └── History
│   ├── Stage Gates
│   │   ├── Gate Definition
│   │   ├── Readiness
│   │   ├── Review
│   │   └── Decision
│   └── Meetings
│       ├── Calendar
│       ├── Agendas
│       ├── Minutes
│       ├── Actions
│       └── Decisions
│
├── Procurement
│   ├── Procurement Plan
│   ├── Vendors
│   ├── Vendor Categories (v1208)
│   ├── Contracts
│   ├── Purchase Requests
│   ├── Deliverables
│   ├── Vendor Performance
│   └── Contract Closure
│
├── Benefits
│   ├── Benefits Register
│   ├── Benefit Owners
│   ├── Measures
│   ├── Target Dates
│   ├── Realisation Tracking
│   └── Post-Implementation Review
│
├── Documents
│   ├── Document Register
│   ├── Project Documents
│   ├── Templates
│   ├── Version History
│   ├── Reviews
│   └── Approvals
│
├── Reports
│   ├── Project Status Report
│   ├── Executive Report
│   ├── Schedule Report
│   ├── Cost Report
│   ├── RAID Report
│   ├── Change Report
│   ├── Resource Report
│   ├── Quality Report
│   ├── Testing Report
│   ├── Work Plan Variance (v1180) — Planned (Work Plan Estimated Hours) vs actual (Timesheet
│   │   hours) per team member, for Time & Material projects
│   └── Custom Reports
│
└── Project Closure
    ├── Closure Checklist
    ├── Final Acceptance
    ├── Outstanding Items
    ├── Handover
    ├── Lessons Learned
    ├── Benefits Transition
    ├── Archive
    └── Closure Report
```

---

# 4. FIN — Banking & Financial Services

```text
BANKING & FINANCIAL SERVICES
│
├── Banking Transformation
│   ├── Transformation Overview
│   ├── Transformation Roadmap
│   ├── Business Units
│   ├── Workstreams
│   ├── Regulatory Milestones
│   └── Transformation Readiness
│
├── Core Banking
│   ├── Product Configuration
│   │   ├── Deposits
│   │   ├── Lending
│   │   ├── Payments
│   │   ├── Customer
│   │   └── Fees / Charges
│   ├── Parameterisation
│   │   ├── Global Parameters
│   │   ├── Product Parameters
│   │   ├── Branch Parameters
│   │   └── Accounting Parameters
│   ├── Interfaces
│   │   ├── Interface Register
│   │   ├── Upstream Systems
│   │   ├── Downstream Systems
│   │   ├── File Interfaces
│   │   ├── APIs
│   │   └── Interface Testing
│   ├── Environments
│   │   ├── Development
│   │   ├── SIT
│   │   ├── UAT
│   │   ├── Pre-Production
│   │   ├── Production
│   │   └── DR
│   └── Customisation
│       ├── Register
│       ├── Business Justification
│       ├── Design
│       ├── Build
│       ├── Testing
│       └── Deployment
│
├── Data Migration
│   ├── Data Migration Strategy (v1328 — was Migration Strategy)
│   ├── Data Scope
│   ├── Source Systems
│   ├── Data Mapping
│   ├── Data Cleansing
│   ├── Data Transformation
│   ├── Migration Rules
│   ├── Mock Migrations
│   │   ├── Mock 1
│   │   ├── Mock 2
│   │   ├── Dress Rehearsal
│   │   └── Final Migration
│   ├── Migration Runbook (v1337)
│   │   ├── Run Summary
│   │   └── Steps by Window and Batch
│   ├── Runbook Steps (v1337)
│   ├── Reconciliations
│   │   ├── Record Counts
│   │   ├── Financial
│   │   ├── Customer
│   │   ├── Account
│   │   └── Exceptions
│   ├── Migration Defects
│   └── Migration Sign-Off
│
├── Testing & Assurance
│   ├── SIT
│   │   ├── Plan
│   │   ├── Cases
│   │   ├── Execution
│   │   └── Defects
│   ├── UAT
│   │   ├── Plan
│   │   ├── Business Testers
│   │   ├── Cases
│   │   ├── Execution
│   │   └── Sign-Off
│   ├── Regression
│   ├── Performance Testing
│   ├── Security Testing
│   ├── DR Testing
│   └── Operational Readiness Testing
│
├── Regulatory & Compliance
│   ├── Regulatory Requirements
│   ├── Central Bank Requirements
│   ├── AML / CFT
│   ├── KYC
│   ├── Sanctions
│   ├── Data Privacy
│   ├── Audit Requirements
│   ├── Compliance Evidence
│   └── Regulatory Sign-Off
│
├── Payments & Channels
│   ├── Payments
│   │   ├── Domestic
│   │   ├── International
│   │   ├── Clearing
│   │   └── Settlement
│   ├── Digital Channels
│   │   ├── Internet Banking
│   │   ├── Mobile Banking
│   │   ├── USSD
│   │   └── APIs
│   ├── Cards
│   ├── ATMs
│   ├── Agency Banking
│   └── Channel Readiness
│
├── Change Management (v1339)
│   ├── Change Management Strategy (v1339)
│   ├── Change Impact Assessment (v1339)
│   ├── Change Readiness (v1339)
│   ├── Change Network (v1339)
│   ├── Change Communications & Engagement (v1339)
│   ├── Resistance & Concerns (v1339)
│   ├── Adoption Tracking (v1339)
│   └── Change Sign-Off (v1339)
│
├── Training (v1339)
│   ├── Training Strategy (v1339)
│   ├── Training Needs Analysis (v1339)
│   ├── Curriculum (v1339)
│   ├── Training Materials (v1339)
│   ├── Trainers (v1339)
│   ├── Training Sessions (v1339)
│   ├── Attendance & Assessment (v1339)
│   ├── Training Environment (v1339)
│   ├── Training Effectiveness (v1339)
│   └── Training Sign-Off (v1339)
│
├── Cutover
│   ├── Cutover Strategy
│   ├── Cutover Plan
│   ├── Cutover Activities
│   ├── Cutover Dependencies
│   ├── Command Centre
│   ├── Go / No-Go
│   ├── Rollback Plan
│   ├── Communications
│   ├── Business Readiness
│   ├── Technology Readiness
│   └── Cutover Sign-Off
│
├── Operational Readiness
│   ├── SOPs
│   ├── Process Readiness
│   ├── Training
│   ├── Branch Readiness
│   ├── Contact Centre Readiness
│   ├── Support Model
│   ├── Monitoring
│   ├── Incident Management
│   └── Readiness Sign-Off
│
├── Go-Live
│   ├── Production Deployment
│   ├── Opening Balances
│   ├── Day-1 Validation
│   ├── Business Verification
│   ├── Technical Verification
│   └── Go-Live Decision
│
└── Hypercare
    ├── Hypercare Plan
    ├── Daily Command Centre
    ├── Incidents
    ├── Defects
    ├── Performance Monitoring
    ├── User Support
    ├── Stabilisation
    └── Exit Criteria
```

---

# 5. CON — Construction & Engineering

```text
CONSTRUCTION & ENGINEERING
│
├── Construction Management
│   ├── Construction Overview
│   ├── Project Sites
│   ├── Construction Packages
│   ├── Workfronts
│   └── Construction Milestones
├── Sites
│   ├── Site Register
│   ├── Site Setup
│   ├── Site Access
│   ├── Site Logistics
│   ├── Site Facilities
│   ├── Site Diary
│   ├── Daily Progress
│   └── Site Closeout
├── Contractors
│   ├── Contractor Register
│   ├── Prequalification
│   ├── Appointments
│   ├── Work Packages
│   ├── Performance
│   ├── Claims
│   └── Closeout
├── Subcontractors
│   ├── Register
│   ├── Approval
│   ├── Scope
│   ├── Mobilisation
│   ├── Performance
│   └── Demobilisation
├── Permits
│   ├── Permit Register
│   ├── Planning Permits
│   ├── Environmental Permits
│   ├── Work Permits
│   ├── Expiry Tracking
│   └── Permit Compliance
├── Design & Engineering
│   ├── Design Packages
│   ├── Drawings
│   ├── Specifications
│   ├── Design Reviews
│   ├── Design Changes
│   ├── Technical Queries
│   └── Approved for Construction
├── RFIs
│   ├── RFI Register
│   ├── New
│   ├── Open
│   ├── Responses
│   ├── Overdue
│   └── Closed
├── Site Instructions
│   ├── Register
│   ├── New Instructions
│   ├── Contractor Response
│   ├── Cost Impact
│   ├── Schedule Impact
│   └── Closure
├── Inspections
│   ├── Inspection Plan
│   ├── Inspection Requests
│   ├── Site Inspections
│   ├── Witness Points
│   ├── Hold Points
│   ├── Results
│   └── Closeout
├── Materials
│   ├── Material Register
│   ├── Submittals
│   ├── Approvals
│   ├── Procurement Status
│   ├── Delivery Tracking
│   ├── Storage
│   ├── Testing
│   └── Usage
├── Plant & Equipment
│   ├── Equipment Register
│   ├── Mobilisation
│   ├── Allocation
│   ├── Availability
│   ├── Maintenance
│   └── Demobilisation
├── Health & Safety
│   ├── HSE Plan
│   ├── Risk Assessments
│   ├── Method Statements
│   ├── Toolbox Talks
│   ├── Safety Inspections
│   ├── Incidents
│   ├── Near Misses
│   ├── Corrective Actions
│   └── HSE Statistics
├── Quality Control
│   ├── ITPs
│   ├── Inspections
│   ├── Test Certificates
│   ├── NCRs
│   ├── Snag / Punch List
│   ├── Corrective Actions
│   └── Quality Closeout
├── Progress Measurement
│   ├── Planned Progress
│   ├── Actual Progress
│   ├── Quantity Measurement
│   ├── Earned Progress
│   ├── Productivity
│   ├── Delays
│   └── Recovery Plans
├── Commercial
│   ├── Bills of Quantities
│   ├── Valuations
│   ├── Variations
│   ├── Claims
│   ├── Payment Certificates
│   ├── Retention
│   └── Final Account
├── Progress Certificates
│   ├── Register
│   ├── Contractor Submission
│   ├── Measurement
│   ├── Certification
│   ├── Approval
│   └── Payment Status
└── Handover & Commissioning
    ├── Commissioning Plan
    ├── Pre-Commissioning
    ├── Testing & Commissioning
    ├── Snag Closure
    ├── As-Built Drawings
    ├── O&M Manuals
    ├── Training
    ├── Handover Certificates
    └── Defects Liability
```

---

# 6. ICT — Information Technology

```text
INFORMATION TECHNOLOGY
│
├── Technology Delivery
│   ├── Delivery Overview
│   ├── Technology Roadmap
│   ├── Workstreams
│   ├── Releases
│   └── Technology Milestones
├── Requirements (category v1338 — replaces the Technology Delivery → Requirements link)
│   ├── Requirements Specification (v1338 — BRD / FRS document; shows the register's requirements and use cases)
│   ├── All Requirements (v1338)
│   ├── Business Requirements (v1338 — register filtered by category)
│   ├── Functional Requirements (v1338 — register filtered by category)
│   ├── Non-Functional Requirements (v1338 — register filtered by category; grouped by area)
│   ├── Use Cases (v1338)
│   ├── Traceability (v1338 menu link to the existing matrix)
│   └── Requirement Changes (v1338 — change requests linked to requirements)
├── Architecture
│   ├── Enterprise Architecture
│   ├── Solution Architecture
│   ├── Application Architecture
│   ├── Data Architecture
│   ├── Integration Architecture
│   ├── Security Architecture
│   ├── Architecture Decisions
│   └── Architecture Reviews
├── Design
│   ├── Functional Design
│   ├── Technical Design
│   ├── UX / UI Design
│   ├── Data Design
│   ├── Integration Design
│   └── Design Approval
├── Environments
│   ├── Development
│   ├── Test
│   ├── SIT
│   ├── UAT
│   ├── Staging
│   ├── Production
│   ├── DR
│   └── Environment Readiness
├── Development
│   ├── Features
│   ├── Components
│   ├── Services
│   ├── APIs
│   ├── Configuration
│   ├── Code Reviews
│   └── Build Status
├── Interfaces
│   ├── Interface Register
│   ├── APIs
│   ├── Events / Messaging
│   ├── Batch / Files
│   ├── Integration Dependencies
│   ├── Interface Testing
│   └── Interface Readiness
├── Data
│   ├── Data Sources
│   ├── Data Models
│   ├── Migration
│   ├── Data Quality
│   ├── Reconciliation
│   └── Data Sign-Off
├── Testing
│   ├── Unit Testing
│   ├── Integration Testing
│   ├── SIT
│   ├── UAT
│   ├── Regression
│   ├── Performance
│   ├── Security
│   └── DR Testing
├── Defects
│   ├── Defect Register
│   ├── Severity
│   ├── Assignment
│   ├── Root Cause
│   ├── Fix
│   ├── Retest
│   └── Closure
├── Releases
│   ├── Release Plan
│   ├── Scope
│   ├── Release Candidates
│   ├── Release Notes
│   ├── Approval
│   ├── Deployment Window
│   └── Closure
├── Deployments
│   ├── Deployment Plan
│   ├── Pre-Deployment Checks
│   ├── Deployment Tasks
│   ├── Smoke Testing
│   ├── Rollback
│   └── Verification
├── Technical Debt
│   ├── Debt Register
│   ├── Architecture Debt
│   ├── Code Debt
│   ├── Infrastructure Debt
│   ├── Security Debt
│   ├── Priority
│   └── Remediation
├── Cybersecurity
│   ├── Security Requirements
│   ├── Threat Assessment
│   ├── Vulnerabilities
│   ├── Penetration Testing
│   ├── Security Exceptions
│   └── Security Sign-Off
└── Production Readiness
    ├── Operational Readiness
    ├── Monitoring
    ├── Logging
    ├── Alerting
    ├── Support Model
    ├── Runbooks
    ├── Disaster Recovery
    ├── Go-Live
    └── Hypercare
```

---

# 7. HLT — Healthcare

```text
HEALTHCARE
│
├── Healthcare Projects
│   ├── Project Overview
│   ├── Clinical Workstreams
│   ├── Operational Workstreams
│   ├── Technology Workstreams
│   └── Healthcare Milestones
├── Clinical Readiness
│   ├── Clinical Requirements
│   ├── Clinical Workflows
│   ├── Clinical Stakeholders
│   ├── Clinical Validation
│   ├── Clinical Training
│   └── Clinical Sign-Off
├── Regulatory Compliance
│   ├── Regulatory Requirements
│   ├── Licensing
│   ├── Accreditation Requirements
│   ├── Compliance Evidence
│   ├── Regulatory Audits
│   └── Regulatory Approval
├── Patient Safety
│   ├── Safety Requirements
│   ├── Patient Safety Risks
│   ├── Clinical Incidents
│   ├── Safety Actions
│   ├── Safety Reviews
│   └── Safety Sign-Off
├── Clinical Systems
│   ├── EHR / EMR
│   ├── Laboratory Systems
│   ├── Pharmacy Systems
│   ├── Radiology Systems
│   ├── Patient Administration
│   ├── Interfaces
│   └── Clinical System Readiness
├── Data Privacy
│   ├── Patient Data Inventory
│   ├── Privacy Requirements
│   ├── Consent
│   ├── Access Controls
│   ├── Data Sharing
│   ├── Retention
│   └── Privacy Assessment
├── Accreditation
│   ├── Accreditation Standards
│   ├── Gap Assessment
│   ├── Evidence
│   ├── Corrective Actions
│   ├── Mock Assessment
│   └── Outcome
├── Facilities & Equipment
│   ├── Facility Readiness
│   ├── Medical Equipment
│   ├── Installation
│   ├── Calibration
│   ├── Validation
│   └── Handover
├── Workforce Readiness
│   ├── Staffing Requirements
│   ├── Recruitment
│   ├── Credentialing
│   ├── Training
│   ├── Competency
│   └── Roster Readiness
├── Quality & Clinical Governance
│   ├── Quality Standards
│   ├── Clinical Audit
│   ├── Quality Indicators
│   ├── Non-Conformance
│   ├── Corrective Action
│   └── Governance Review
└── Operational Readiness
    ├── SOPs
    ├── Patient Journey
    ├── Business Continuity
    ├── Emergency Readiness
    ├── Support Model
    ├── Go-Live Readiness
    └── Post-Go-Live Monitoring
```

---

# 8. GOV — Government & Public Sector

```text
GOVERNMENT & PUBLIC SECTOR
│
├── Public Sector Programme
│   ├── Programme Overview
│   ├── Government Priorities
│   ├── Policy Alignment
│   ├── Ministries / Agencies
│   └── Public Sector Milestones
├── Policy & Mandate
│   ├── Policy Objectives
│   ├── Legal Mandate
│   ├── Strategic Alignment
│   ├── Policy Dependencies
│   └── Policy Approval
├── Public Investment
│   ├── Investment Proposal
│   ├── Appraisal
│   ├── Funding Approval
│   ├── Capital Allocation
│   ├── Expenditure Tracking
│   └── Investment Review
├── Budget & Appropriation
│   ├── Budget Request
│   ├── Approved Budget
│   ├── Appropriation
│   ├── Commitments
│   ├── Actual Expenditure
│   └── Variance
├── Procurement & Tendering
│   ├── Procurement Plan
│   ├── Tender Register
│   ├── Bid Evaluation
│   ├── Awards
│   ├── Contracts
│   ├── Supplier Performance
│   └── Procurement Audit
├── Regulatory & Legal
│   ├── Laws / Regulations
│   ├── Compliance Obligations
│   ├── Legal Reviews
│   ├── Regulatory Approvals
│   └── Compliance Evidence
├── Citizen & Stakeholder Engagement
│   ├── Stakeholder Groups
│   ├── Public Consultation
│   ├── Community Engagement
│   ├── Feedback
│   ├── Complaints
│   └── Communication
├── Inter-Agency Coordination
│   ├── Agencies
│   ├── Dependencies
│   ├── Shared Deliverables
│   ├── Joint Decisions
│   └── Escalations
├── Service Delivery
│   ├── Services
│   ├── Service Standards
│   ├── Coverage
│   ├── Service Readiness
│   ├── Service Performance
│   └── Citizen Outcomes
├── Transparency & Accountability
│   ├── Public Reporting
│   ├── Audit
│   ├── Oversight Reporting
│   ├── Disclosure
│   └── Corrective Actions
└── Benefits & Outcomes
    ├── Public Benefits
    ├── Outcome Indicators
    ├── Target Population
    ├── Baselines
    ├── Results
    └── Impact Evaluation
```

---

# 9. TEL — Telecommunications

```text
TELECOMMUNICATIONS
│
├── Telecom Programme
│   ├── Programme Overview
│   ├── Network Roadmap
│   ├── Service Roadmap
│   ├── Regions
│   └── Rollout Milestones
├── Network Planning
│   ├── Coverage Plan
│   ├── Capacity Plan
│   ├── Spectrum Requirements
│   ├── Technology Selection
│   ├── Site Plan
│   └── Network Design
├── Sites & Towers
│   ├── Site Register
│   ├── Site Acquisition
│   ├── Permits
│   ├── Civil Works
│   ├── Tower Installation
│   ├── Power
│   └── Site Acceptance
├── Radio Access Network
│   ├── RAN Design
│   ├── Equipment
│   ├── Installation
│   ├── Integration
│   ├── Optimisation
│   └── Acceptance
├── Core Network
│   ├── Core Design
│   ├── Hardware / Software
│   ├── Configuration
│   ├── Integration
│   ├── Testing
│   └── Cutover
├── Transmission
│   ├── Fibre
│   ├── Microwave
│   ├── Backhaul
│   ├── Capacity
│   ├── Installation
│   └── Testing
├── OSS / BSS
│   ├── CRM
│   ├── Billing
│   ├── Provisioning
│   ├── Mediation
│   ├── Network Management
│   ├── Interfaces
│   └── Testing
├── Services
│   ├── Voice
│   ├── Data
│   ├── Messaging
│   ├── Enterprise Services
│   ├── Digital Services
│   └── Service Readiness
├── Regulatory
│   ├── Licences
│   ├── Spectrum
│   ├── Coverage Obligations
│   ├── Quality of Service
│   ├── Regulatory Reporting
│   └── Compliance
├── Network Testing
│   ├── Coverage Testing
│   ├── Capacity Testing
│   ├── Drive Testing
│   ├── Performance Testing
│   ├── Failover Testing
│   └── Acceptance
└── Launch & Operations
    ├── Launch Plan
    ├── Commercial Readiness
    ├── Customer Readiness
    ├── Network Operations
    ├── Monitoring
    ├── Incident Management
    └── Optimisation
```

---

# 10. ENR — Energy & Utilities

```text
ENERGY & UTILITIES
│
├── Energy / Utility Programme
│   ├── Programme Overview
│   ├── Assets
│   ├── Service Areas
│   ├── Regulatory Milestones
│   └── Delivery Workstreams
├── Generation / Production
│   ├── Generation Assets
│   ├── Capacity
│   ├── Plant Design
│   ├── Construction
│   ├── Commissioning
│   └── Operational Readiness
├── Transmission
│   ├── Assets
│   ├── Routes
│   ├── Substations
│   ├── Lines
│   ├── Capacity
│   ├── Testing
│   └── Energisation
├── Distribution
│   ├── Distribution Network
│   ├── Feeders
│   ├── Transformers
│   ├── Connections
│   ├── Reliability
│   └── Network Expansion
├── Utility Assets
│   ├── Asset Register
│   ├── Installation
│   ├── Inspection
│   ├── Maintenance
│   ├── Replacement
│   └── Handover
├── Metering
│   ├── Metering Strategy
│   ├── Meter Register
│   ├── Smart Metering
│   ├── Installation
│   ├── Testing
│   └── Meter Data
├── Grid / Network Integration
│   ├── Connection Applications
│   ├── Studies
│   ├── Protection
│   ├── SCADA
│   ├── Integration Testing
│   └── Grid Approval
├── Regulatory & Environmental
│   ├── Licences
│   ├── Environmental Assessment
│   ├── Land / Wayleaves
│   ├── Regulatory Approvals
│   ├── Compliance Monitoring
│   └── Reporting
├── Health, Safety & Environment
│   ├── HSE Plan
│   ├── Permit to Work
│   ├── Safety Risks
│   ├── Incidents
│   ├── Environmental Monitoring
│   └── Corrective Actions
├── Outages & Cutovers
│   ├── Outage Plan
│   ├── Customer Impact
│   ├── Switching Plan
│   ├── Isolation
│   ├── Restoration
│   └── Post-Outage Review
└── Operations Readiness
    ├── Control Centre
    ├── Maintenance
    ├── Spares
    ├── Training
    ├── Emergency Response
    ├── Business Continuity
    └── Handover
```

---

# 11. MFG — Manufacturing

```text
MANUFACTURING
│
├── Manufacturing Programme
│   ├── Programme Overview
│   ├── Plants
│   ├── Production Lines
│   ├── Product Families
│   └── Industrialisation Milestones
├── Product Industrialisation
│   ├── Product Definition
│   ├── BOM
│   ├── Process Design
│   ├── Routing
│   ├── Work Instructions
│   └── Production Readiness
├── Plant & Facility
│   ├── Plant Layout
│   ├── Utilities
│   ├── Facility Modifications
│   ├── Safety
│   ├── Commissioning
│   └── Handover
├── Production Lines
│   ├── Line Design
│   ├── Equipment
│   ├── Installation
│   ├── Line Balancing
│   ├── Trial Runs
│   └── Ramp-Up
├── Equipment & Tooling
│   ├── Equipment Register
│   ├── Procurement
│   ├── FAT
│   ├── Installation
│   ├── SAT
│   ├── Calibration
│   └── Maintenance Readiness
├── Supply Chain
│   ├── Suppliers
│   ├── Materials
│   ├── Lead Times
│   ├── Logistics
│   ├── Inventory
│   └── Supply Risk
├── Quality
│   ├── Quality Plan
│   ├── Control Plan
│   ├── Inspections
│   ├── First Article
│   ├── NCR
│   ├── CAPA
│   └── Quality Release
├── Process Validation
│   ├── Process Qualification
│   ├── Trial Production
│   ├── Capability Studies
│   ├── Validation Results
│   └── Approval
├── Production Readiness
│   ├── Materials
│   ├── Labour
│   ├── Equipment
│   ├── Quality
│   ├── Maintenance
│   ├── Safety
│   └── Readiness Gate
├── Ramp-Up
│   ├── Ramp-Up Plan
│   ├── Volume Targets
│   ├── Yield
│   ├── Scrap
│   ├── Productivity
│   └── Stabilisation
└── Continuous Improvement
    ├── Improvement Register
    ├── Lean Initiatives
    ├── Waste Reduction
    ├── Process Improvement
    ├── Benefits
    └── Lessons Learned
```

---

# 12. EDU — Education

```text
EDUCATION
│
├── Education Programme
│   ├── Programme Overview
│   ├── Institutions
│   ├── Faculties / Departments
│   ├── Academic Calendar
│   └── Education Milestones
├── Curriculum
│   ├── Curriculum Design
│   ├── Programmes
│   ├── Courses
│   ├── Learning Outcomes
│   ├── Reviews
│   └── Approval
├── Academic Programmes
│   ├── Programme Register
│   ├── Requirements
│   ├── Delivery Plan
│   ├── Assessment Strategy
│   └── Programme Review
├── Student Services
│   ├── Admissions
│   ├── Registration
│   ├── Student Support
│   ├── Financial Aid
│   ├── Records
│   └── Graduation
├── Teaching & Learning
│   ├── Teaching Plan
│   ├── Learning Materials
│   ├── Timetables
│   ├── Delivery
│   ├── Assessment
│   └── Feedback
├── Digital Learning
│   ├── LMS
│   ├── Digital Content
│   ├── Online Courses
│   ├── Virtual Classrooms
│   ├── User Readiness
│   └── Support
├── Accreditation & Quality
│   ├── Accreditation Standards
│   ├── Programme Accreditation
│   ├── Institutional Accreditation
│   ├── Evidence
│   ├── Quality Reviews
│   └── Improvement Actions
├── Facilities
│   ├── Classrooms
│   ├── Laboratories
│   ├── Libraries
│   ├── Accommodation
│   ├── ICT Facilities
│   └── Readiness
├── Research
│   ├── Research Projects
│   ├── Grants
│   ├── Ethics Approval
│   ├── Publications
│   └── Research Outcomes
└── Education Outcomes
    ├── Enrolment
    ├── Retention
    ├── Completion
    ├── Achievement
    ├── Graduate Outcomes
    └── Impact
```

---

# 13. NGO — NGO / Development

```text
NGO / DEVELOPMENT
│
├── Development Programme
│   ├── Programme Overview
│   ├── Countries / Regions
│   ├── Communities
│   ├── Thematic Areas
│   └── Programme Milestones
├── Donor Management
│   ├── Donor Register
│   ├── Funding Agreements
│   ├── Grant Conditions
│   ├── Reporting Calendar
│   ├── Donor Communications
│   └── Donor Compliance
├── Grants
│   ├── Grant Register
│   ├── Applications
│   ├── Awards
│   ├── Budget
│   ├── Conditions
│   ├── Disbursements
│   └── Grant Closeout
├── Beneficiaries
│   ├── Beneficiary Groups
│   ├── Eligibility
│   ├── Registration
│   ├── Services / Assistance
│   ├── Safeguarding
│   └── Feedback
├── Field Operations
│   ├── Field Offices
│   ├── Field Teams
│   ├── Activity Plans
│   ├── Missions
│   ├── Logistics
│   └── Field Reports
├── Monitoring & Evaluation
│   ├── Results Framework
│   ├── Indicators
│   ├── Baselines
│   ├── Targets
│   ├── Data Collection
│   ├── Results
│   └── Evaluation
├── Logical Framework
│   ├── Impact
│   ├── Outcomes
│   ├── Outputs
│   ├── Activities
│   ├── Indicators
│   ├── Means of Verification
│   └── Assumptions
├── Safeguarding
│   ├── Safeguarding Plan
│   ├── Risks
│   ├── Incidents
│   ├── Referrals
│   ├── Investigations
│   └── Corrective Actions
├── Compliance
│   ├── Donor Compliance
│   ├── Regulatory Compliance
│   ├── Anti-Fraud
│   ├── Procurement Compliance
│   ├── Audit
│   └── Corrective Actions
├── Partners
│   ├── Partner Register
│   ├── Due Diligence
│   ├── Agreements
│   ├── Capacity Assessment
│   ├── Performance
│   └── Closeout
└── Impact & Learning
    ├── Outcome Tracking
    ├── Impact Assessment
    ├── Lessons Learned
    ├── Case Studies
    ├── Knowledge Products
    └── Programme Closeout
```

---

# 14. RET — Retail

```text
RETAIL
│
├── Retail Programme
│   ├── Programme Overview
│   ├── Regions
│   ├── Stores
│   ├── Channels
│   └── Retail Milestones
├── Store Development
│   ├── Site Selection
│   ├── Lease
│   ├── Store Design
│   ├── Fit-Out
│   ├── Merchandising Setup
│   ├── Readiness
│   └── Store Opening
├── Store Portfolio
│   ├── Store Register
│   ├── New Stores
│   ├── Refurbishments
│   ├── Relocations
│   ├── Closures
│   └── Store Performance
├── Merchandising
│   ├── Categories
│   ├── Product Range
│   ├── Planograms
│   ├── Promotions
│   ├── Pricing
│   └── Launch Readiness
├── Supply Chain
│   ├── Suppliers
│   ├── Purchase Orders
│   ├── Warehousing
│   ├── Distribution
│   ├── Replenishment
│   ├── Inventory
│   └── Supply Risks
├── Point of Sale
│   ├── POS Requirements
│   ├── Hardware
│   ├── Software
│   ├── Payments
│   ├── Integration
│   ├── Testing
│   └── Deployment
├── E-Commerce
│   ├── Website
│   ├── Mobile
│   ├── Product Catalogue
│   ├── Orders
│   ├── Payments
│   ├── Fulfilment
│   └── Customer Service
├── Customer Experience
│   ├── Customer Journey
│   ├── Loyalty
│   ├── Service Standards
│   ├── Complaints
│   ├── Feedback
│   └── Experience Metrics
├── Retail Operations
│   ├── SOPs
│   ├── Staffing
│   ├── Training
│   ├── Inventory
│   ├── Cash Management
│   └── Opening Readiness
├── Loss Prevention
│   ├── Loss Risks
│   ├── Fraud
│   ├── Shrinkage
│   ├── Security Controls
│   ├── Incidents
│   └── Corrective Actions
└── Launch & Stabilisation
    ├── Launch Plan
    ├── Store Readiness
    ├── Customer Communications
    ├── Hypercare
    ├── Performance Monitoring
    └── Stabilisation
```

---

# 15. GEN — General Project Management

```text
GENERAL PROJECT MANAGEMENT
│
├── Project Management
│   └── Use the complete Generic/Core PM menu in Section 3
├── Optional Capability Packs
│   ├── Advanced Planning
│   ├── Advanced Testing
│   ├── PMO
│   ├── Programme Management
│   ├── Portfolio Management
│   │   ├── Scoring (v1354) → Portfolio Manager §3 Scope & Requirements (Prioritisation & Selection)
│   │   └── Scenarios (v1354) → Portfolio Manager §3 Scope & Requirements (Prioritisation & Selection)
│   ├── Benefits Management
│   └── Advanced Reporting
└── Organisation Configuration
    ├── Enabled Modules
    ├── Menu Preferences
    ├── Templates
    ├── Reference Data
    └── Feature Entitlements
```

---

# 16. Reuse and Rationalisation Rules

Before creating any menu item/page/module, classify it as:

```text
A. Existing Generic PM Capability
B. Existing Shared Capability + Industry Configuration
C. Industry-Specific Extension
D. Genuine New Industry Capability
E. Filtered / Reporting View of Existing Data
F. Template / Workflow / Reference Data Only
```

Examples:

- `FIN > Testing & Assurance > UAT` should normally reuse the shared Testing engine.
- `CON > Health & Safety > Risks` should normally reuse the shared Risk engine with HSE classification/configuration.
- `ICT > Defects` should normally reuse the shared defect/testing capability.
- Industry-specific terminology, templates, workflows and dashboards should not automatically result in duplicate modules.

Preferred pattern:

```text
Generic Capability
   ├── Generic configuration
   ├── Industry configuration
   ├── Industry templates
   ├── Industry terminology
   └── Industry reporting
```

Avoid:

```text
Generic Risk Module
Banking Risk Module
Construction Risk Module
Healthcare Risk Module
...
```

unless the domain model is genuinely materially different.

---

# 17. Menu Depth / UX Rule

This taxonomy is intentionally deep for functional decomposition. Do **not** necessarily render every level directly in the left sidebar.

Recommended UX mapping:

```text
Level 1 = Sidebar section / domain
Level 2 = Expandable menu
Level 3 = Route/page
Level 4+ = Tabs, sub-navigation, filters, workflow steps, or page sections
```

The SaaS interface should remain simple and understandable.

---

# 18. Registration and Provisioning Behaviour

```text
Registration
    ↓
Industry Selected
    ↓
Organisation Created
    ↓
Generic/Core PM Pack Assigned
    ↓
Industry Pack Assigned
    ↓
Subscription Entitlements Applied
    ↓
Organisation Overrides Applied
    ↓
Role Permissions Applied
    ↓
Resolved Menu
```

Industry determines the default capability pack. It should not hard-code the final sidebar.

---

# 19. Required Claude Mapping Before Implementation

Claude must first map this taxonomy to the current codebase/database.

Produce a table such as:

| Industry | Taxonomy Path | Existing Capability | Action | Route | Feature | Permission | Notes |
|---|---|---|---|---|---|---|---|
| FIN | Core Banking > Interfaces | Existing integration capability | Reuse / Configure | ... | ... | ... | ... |
| CON | Inspections > Site Inspections | None | New candidate | TBD | ... | ... | PRD decision |
| ICT | Testing > UAT | Shared Testing | Reuse | ... | ... | ... | Industry template/filter |
| HLT | Data Privacy | Existing compliance capability | Extend | ... | ... | ... | ... |

Do not proceed directly from taxonomy text to creating empty pages.

---

# 20. Admin Governance

The Admin system should govern DB-driven configuration for concepts equivalent to:

```text
Industry Management
├── Industries
├── Industry Segments
├── Industry Packs
├── Pack Features
├── Pack Menus
├── Pack Templates
├── Pack Reference Data
├── Industry Activation
└── Change / Version History
```

Exact tables/modules must reuse existing Admin architecture wherever possible.

---

# 21. Recommended Initial Rollout

1. Audit current menus/routes/features.
2. Rationalise the industry master.
3. Rationalise the Generic/Core PM menu pack.
4. Define industry pack structures.
5. Attach only taxonomy items already backed by working capabilities.
6. Classify unbuilt branches as roadmap/backlog rather than creating empty pages.
7. Apply role/permission and subscription resolution.
8. Apply organisation-level industry provisioning.
9. Add Admin governance.
10. Expand industry capabilities incrementally through approved PRDs/plans.

---

# 22. Final Principle

> **Project Nidus should provide one configurable SaaS PMIS, with a strong generic PM core and industry-aware capability packs—not separate PMIS implementations per industry.**

---

# 23. Project Planner (planner.<domain>) — pln_ menus (v1239)

The standalone Project Planner product has its own sidebar (`pln_` rows, `/app/...` paths). It reuses the shared planning screens; it never shows Platform (`plat_`) or Simulator (`sim_`) rows, and those sidebars never show `pln_` rows. Level 4 tabs are the schedule sub-navigation (Section 17).

```text
Project Planner
├── Home (v1239)
├── Projects (v1239)
├── Schedule (v1239)
│   ├── Plan grid
│   ├── Plan Sheet (renamed from Gantt, v1265)
│   ├── Board
│   ├── Calendar
│   ├── Network
│   ├── Critical path
│   ├── Look-ahead
│   ├── Variance
│   ├── Milestones
│   └── Baselines
├── Project setup (v1239)
│   ├── Calendars & exceptions
│   ├── Dependencies
│   └── Members & invitations
├── Planning Hub (v1239)
│   ├── Overview
│   ├── Intelligence
│   ├── Scenarios
│   ├── Product breakdown
│   ├── Plan health
│   ├── AI plan draft
│   ├── Executive view
│   ├── Recovery
│   ├── Confidence forecast
│   ├── Governance gates
│   ├── Micro-plans
│   └── Portfolio collisions
├── Workload (v1239)
├── Timesheets (v1239)
│   └── My week
├── Import / export (v1239)
└── Settings (v1239)
    ├── Workspace
    ├── Intelligence rules
    ├── Governance-gate rules
    ├── Billing
    └── Upgrade
```

Schedule sub-navigation (Level 4, every shell — Platform, Simulator and Planner, v1239): Tasks · Board · Plan Sheet (renamed from Gantt, v1265) · Network · Critical path · Milestones · Look-ahead · Variance · Dependencies · Calendar · Baselines · Workload · Level resources (v1354) · Levelling proposals (v1354) · My time · Import / export · Due dates.

# 24. Ask Nidus and AI (v1272)

Additive entries for the AI agents foundation (PRD `projectprd/v1272_ai_agents_foundation_PRD.md`, D19). Existing entries above are unchanged; the "AI Assistant" / "AI Workspace" leaves now display as "Ask Nidus". Agents themselves are in-page buttons, not menus: "Draft with AI" (highlight report create page), "File to registers" (meeting page), "Suggest mapping" (bulk-upload flows) and the floating Ask Nidus widget on every page.

```text
Platform
├── Ask Nidus (v1272 — label of the existing /platform/ai leaf)
├── Account / Organisation Settings
│   ├── AI Settings (v1272) — AI notice, on/off, retention, AI credit usage
│   └── Integrations & Security (v1356) → § Project Setup / organisation
│       ├── API keys (v1356)
│       ├── Webhooks (v1356)
│       ├── SCIM provisioning (v1356)
│       ├── Single sign-on (v1356)
│       └── API reference (v1356)
├── Template Library
│   └── Highlight report layouts (v1272) — sections, order, AI drafting instructions
└── Reports
    └── Report Builder (v1272 — now runs on the Ask Nidus data catalogue)

Simulator
├── Ask Nidus (v1272 — label of the existing AI Workspace leaves, /simulator/ai-workspace)
├── PMO Admin
│   ├── AI Settings (v1272)
│   └── Highlight report layouts (v1272)
└── Delivery → Reporting
    └── Report Builder (v1272)

Project Planner
├── Ask Nidus (v1272) — schedule, resources and dependencies only
└── Settings
    ├── AI settings (v1272)
    └── Integrations & Security (v1356) — API keys, webhooks, SCIM, SSO, API reference
```


# 25. Communications (v1289)

Additive entries. Comms Hub pages (team messaging, direct messages, meeting summaries and the AI review queue for meeting follow-ups) now have one home: a **Communications** section in the Core PM sidebar. The same section appears for PMO, Project Manager, Team Manager, Team Lead and Team Member roles. Existing entries above are unchanged: **Governance → Meetings** stays the place for meetings on the Platform, and **Stakeholders → Communications** stays the communication *plan* (who is told what, when). This section is for the conversations themselves.

Rules carried forward:

- One page, one menu home. Pages are not duplicated across sections (Meetings is under Governance, so the Platform Communications section links to Meeting Summaries, not Meetings).
- Create actions are not menu items. "Schedule Meeting" is the button on the Meetings page.
- Every `/platform/comms/*` and `/simulator/comms/*` page is grouped into this section by the sidebar, in every layout, even if its menu row has no parent.

```text
Platform
└── Communications (v1289)
    ├── Comms Hub (v1289) — /platform/comms
    ├── Channel Messages (v1289) — /platform/comms/messages
    ├── Direct Messages (v1289) — /platform/comms/direct
    ├── Meeting Summaries (v1289) — /platform/comms/meetings/summaries
    └── Pending AI Reviews (v1289) — /platform/comms/pending-review
        (meetings themselves: Governance → Meetings — /platform/comms/meetings)

Simulator
└── Practice Communications (v1289)
    ├── Comms Hub (v1289) — /simulator/comms
    ├── Channel Messages (v1289) — /simulator/comms/messages
    ├── Direct Messages (v1289) — /simulator/comms/direct
    ├── Meetings (v1289) — /simulator/comms/meetings
    ├── Meeting Summaries (v1289) — /simulator/comms/meetings/summaries
    └── Pending AI Reviews (v1289) — /simulator/comms/pending-review
```

# 26. PMO Configuration (v1292)

Additive entries (PRD `projectprd/v1292_pmo_configuration_managed_areas_PRD.md`). PMO Configuration is the organisation's guided entry point into its setup pages, and the landing page of the sidebar's **Organisation** zone tab. Its areas (Delivery Methodology, Risk Categories, … AI Settings) are page content, not menu items.

```text
Platform
└── PMO Configuration (v988) — /platform/pmo-admin/configuration
        (v1292: also shown to Account Owners)

Simulator
└── PMO Admin
    ├── PMO Configuration (v1292) — /simulator/pmo/configuration
    └── AI Settings (v1272)
```

Additive entries (v1352 Slice 1, PRD `projectprd/v1352_background_jobs_PRD.md` D7) — reminder lead times per
record type (risk reviews, issues, actions, milestones, sign-offs, daily log items), also a PMO Configuration area:

```text
Platform
└── PMO Admin (pmo-cat-admin)
    └── Reminder Lead Times (v1352) — /platform/pmo-admin/reminder-lead-times → Organisation zone (PMO sub-menu)

Simulator
└── PMO Admin (sim_pmo_cat_admin)
    └── Reminder Lead Times (v1352) — /simulator/pmo/reminder-lead-times → Organisation zone (PMO sub-menu, practice projects)
```

---

# 27. Consolidated role sidebar (v1341)

This taxonomy stays the catalogue (what exists). Where each item appears in the consolidated
sidebar of each role is data, not part of this tree: `public.menu_item_placements` (section,
sub-menu parent, shared slot, order, per placement key), seeded by SQL v1450 (Project Manager:
Core PM + Banking), v1451 (other industry packs), v1454 (Simulator), v1455 (Team Lead / Team
Member), v1457 (Programme / Portfolio), v1458 (governance profiles) and v1459 (PMO), and edited in
Admin › System › Menu Placements. The section list is `public.menu_sections` (v1449). See
`Documentation/Consolidated_Role_Menus_Guide_v1341.md`.

New in v1341 (catalogue rows shown only in the consolidated sidebar, `is_visible = FALSE`):
- Project Setup › Project Settings (v1341) — sub-menu container
- Project Setup › Project Settings › Industry Modules (v1341)
- Simulator › Project Setup › Industry Modules (v1341) — practice projects
- Project Setup › Management Strategies (v1463) — sub-menu: Quality, Risk, Communication, Configuration Management Strategies, Document Governance
- Reports & Documents › Project Reports (v1463) — sub-menu: Checkpoint, Highlight, Issue, Exception, End Stage, End Project reports
- Deliver & Test › Agile Tools (v1463) — sub-menu: Releases / Sprints, Story Map, Value Stream Map, Kaizen Board, Planning Poker, Agile Process Forms
- Plan & Schedule › ITTO (v1463) — sub-menu: ITTO Project, ITTO Templates, ITTO Drafts
- Risks, Changes & Governance › RAID Registers (v1463) — sub-menu: Risk, Issue, Assumptions, Constraints registers
- Home › My Work (v1463) — sub-menu: My Tasks, My Daily Log, My Expenses, Calendar
- Banking & Financial Services › Core Banking › Environments (v1464) → §2 Project Setup › Project Settings, beside Environments (full form: hosting model, IP address, cloud setup)
- Project Setup › Project Settings › Environments (v1466) — one entry, shared slot: Environments · Banking & Financial Services · Information Technology tabs on industry projects
- Project Setup › Project Settings › Environments (v1342, SQL v1467–v1469) → §2 Project Setup › Project Settings — one Environments register for every project (common form + Banking tab on Banking projects); replaces the core test-environments page and the Banking / IT Environments registers (retired, switched off); no tab strip
- Home › My Approvals (v1343, SQL v1476) → §1 Home — tabs: Timesheet flags · Document reviews; every role with My Tasks (Platform `/platform/my-approvals`, Simulator `/simulator/practice-projects/my-approvals`)
- Home › My Work › Meeting Follow-ups (v1343) → §1 Home › My Work — tab beside My Tasks (slot `my_work_items`); meeting action items assigned to me
- Risks, Changes & Governance › Governance › Approvals History (v1343) → §6 — tab beside Stage Gates and Meetings (slot `governance`); decided authorisation requests, read-only
- Home › Communications › Messages (v1343 tabs) → §1 Home — Comms Hub · Channels · Direct · Meeting Summaries as one entry with tabs (slot `messages`)
- Role menu: Project Administrator — placement key `support` (v1343, SQL v1471): the Project Manager's placements minus authority pages, plus Team Timesheets / My Timesheets (proposal §6.7a)


# 28. Organisation data export and deletion (v1358)

Additive entries (PRD `projectprd/v1358_organisation_data_export_and_deletion_PRD.md`). Account Owner only. Deletion requests, legal hold and ownership transfer arrive in later slices on the same page and in Admin. Simulator has no organisation-level page: learners use the Privacy Center (v1108).

```text
Platform
└── Account / Organisation Settings
    └── Data export (v1358) → § Organisation zone — request a full export, download the ZIP parts for 7 days

Project Planner
└── Settings
    └── Data export (v1358)
```

# 29. Early Warning (v1365)

Additive entries (PRD `projectprd/v1365_early_warning_project_health_PRD.md`). Add-on module `early_warning` (v1363): the menus show only when the organisation has the module (`menu_items.module_code`). The level badge on the projects list and PM dashboard is not a menu item.

```text
Platform
├── Risks, Changes & Governance
│   └── Early Warning (v1365) → §6 Risks, Changes & Governance, beside Risks — /pm/planning/early-warning (warning detail: …/early-warning/:warningId)
└── PMO
    ├── Risk, Issues & Quality › Early Warning Overview (v1365) → § Oversight zone, 6 Risks, Changes & Governance (also programme / portfolio) — /pmo/planning/early-warning/overview
    └── PMO Admin › Early Warning Thresholds (v1365) → § Organisation zone — /pmo/planning/early-warning/settings

Simulator
├── Early Warning (v1365) → §6 Risks, Changes & Governance — /simulator/pm/planning/early-warning
├── PMO › Governance › Early Warning Overview (v1365) — /simulator/pmo/planning/early-warning/overview
└── PMO Admin › Early Warning Thresholds (v1365) — /simulator/pmo/planning/early-warning/settings

Project Planner
└── Planning Hub › Early Warning (v1365) — /app/planning/early-warning (schedule and activity signals only)
```


# 30. Lessons to Risks (v1367)

Additive entries (PRD `projectprd/v1367_lessons_to_risks_PRD.md`). Add-on module `lessons_to_risks` (v1363): the menus show only when the organisation has the module (`menu_items.module_code`). The "From lessons" view inside the risk register, the after-create notice, the "From lesson" line on a risk and the "Used on N projects" line on a lesson are not menu items.

```text
Platform
├── Risks, Changes & Governance
│   └── Risk Register › From lessons (v1367, view inside the register, not a menu item) — /pm/controls/risk-register?view=lessons
└── PMO
    └── Risk, Issues & Quality › Lesson Reuse (v1367) → § Oversight zone, 6 Risks, Changes & Governance, beside Lessons Log (also portfolio) — /pmo/oversight/lesson-reuse (tabs: Lesson reuse · Settings)

Simulator
├── Practice Risk Register › From lessons (v1367, view inside the register, not a menu item) — /simulator/practice-risk-register?view=lessons
└── PMO › Lesson Reuse (v1367), beside Lessons Log — /simulator/pmo/oversight/lesson-reuse (tabs: Lesson reuse · Settings)

Admin
└── System › Lessons to Risks Defaults (Admin v284) — /system/lessons-to-risks
```

# 31. Benefits that survive closure (v1368)

Additive entries (PRD `projectprd/v1368_benefits_after_closure_PRD.md`). Add-on module `benefits_after_closure` (v1363): the menus show only when the organisation has the module (`menu_items.module_code`). The Benefits handover step in the closure form, the "Benefits due" card on the PM home page and the reminders are not menu items.

```text
Platform
├── Readiness, Benefits & Close
│   ├── Benefits › My benefits (v1368) → §8 Readiness, Benefits & Close, beside Benefits Register (also team, team_member) — /platform/benefits/my-benefits
│   │   └── one benefit (tabs: Details · Measurements · History · Audit details) — /platform/benefits/my-benefits/:benefitRef, Record a measurement — …/:benefitRef/record
│   └── Project Closure › Benefits handover (v1368, step inside the closure form, not a menu item)
└── PMO
    └── Benefits After Closure (v1368) → § Oversight zone, 6 Risks, Changes & Governance, beside Lesson Reuse (also portfolio) — /pmo/oversight/benefits-after-closure (tabs: Benefits · Incomplete closures · Settings)

Simulator
├── Benefits › Benefits Register (v1368: now lists practice benefits; create / view / edit pages) — /simulator/benefits/register, /simulator/benefits/create, /simulator/benefits/:id, /simulator/benefits/:id/edit
├── Benefits › My benefits (v1368), beside Benefits Register — /simulator/benefits/my-benefits (+ /:benefitRef, /:benefitRef/record)
├── Closing a project › Benefits handover (v1368, step on the page, with Advance one period; not a menu item)
└── PMO › Benefits After Closure (v1368), beside Lesson Reuse — /simulator/pmo/oversight/benefits-after-closure (tab: Benefits)

Admin
└── System › Benefits After Closure Defaults (Admin v285) — /system/benefits-after-closure
```

# 32. Offline site and field capture (v1369)

Additive entries (PRD `projectprd/v1369_offline_field_capture_PRD.md`). Add-on module `field_capture` (v1363): the menus show only when the organisation has the module (`menu_items.module_code`). The "Waiting to sync" badge, the sign-out warning, the Photos field type and the capture details card on the Audit tab are not menu items.

```text
Platform
├── Home
│   └── Offline & sync (v1369) → §1 Home, after Ask Nidus (also team, team_member, programme, portfolio, pmo_oversight) — /platform/offline-sync
│       ├── one offline project (register records, my open tasks) — /platform/offline-sync/project/:projectRef
│       ├── new or changed record — /platform/offline-sync/record/new?project=&register=, /platform/offline-sync/record/:recordId
│       ├── task progress update — /platform/offline-sync/task/:taskId
│       └── Resolve a clash — /platform/offline-sync/clash/:clientId
└── PMO
    └── Field capture (v1369) → § Oversight zone, 6 Risks, Changes & Governance, beside Benefits After Closure (also portfolio) — /pmo/oversight/field-capture (tabs: Settings · Registers · Offline devices)

Simulator
├── Home › Offline & sync (v1369, with Practise offline and Try a clash) — /simulator/offline-sync (+ project, record, task, clash pages as Platform)
└── PMO › Field capture (v1369), beside Benefits After Closure — /simulator/pmo/oversight/field-capture (tab: Offline devices)

Project Planner
└── Settings › Offline & sync (v1369) — /app/offline-sync (+ project, record, task, clash pages)

Admin
└── System › Field Capture Defaults (Admin v287) — /system/field-capture
```

# 33. Approvals and updates on the move (v1370)

Additive entries (PRD `projectprd/v1370_approvals_on_the_move_PRD.md`). Add-on module `mobile_approvals` (v1363): the menus show only when the organisation has the module (`menu_items.module_code`). The approval item page, the quick update page and the highlight report "started from" line are not menu items.

```text
Platform
├── Home
│   ├── Phone approvals (v1370) → §1 Home, beside Notification Preferences (all placement keys) — /platform/phone-approvals
│   │   ├── one approval (summary, Open full record, justification, Approve / Reject) — /platform/phone-approvals/:type/:ref
│   │   └── Quick update (tabs: Status · Issue / risk) — /platform/phone-approvals/update
│   └── Approval alerts (v1370) → §1 Home, beside Notification Preferences — /platform/approval-alerts
├── Monitor & Report
│   └── Status updates (v1370) → footer Reports, after Highlight Reports — /pm/reporting/status-updates
└── PMO
    └── Approvals on the move (v1370) → § Oversight zone, 6 Risks, Changes & Governance, beside Field capture — /pmo/oversight/approvals-on-the-move

Simulator
├── Home › Phone approvals (v1370) — /simulator/phone-approvals (+ item and quick update pages as Platform)
├── Home › Approval alerts (v1370, code shown on screen) — /simulator/approval-alerts
├── Home › Phone preview (v1370, every message the real system would send) — /simulator/phone-preview
└── Status updates (v1370), after Highlight Reports — /simulator/practice-status-updates

Admin
└── System › Messaging & Approvals (Admin v288) — /system/messaging-approvals (tabs: Defaults · Provider · Usage & top-ups · Audit details)
```

# 34. Client and donor portal with evidence (v1371)

Additive entries (PRD `projectprd/v1371_client_donor_portal_evidence_PRD.md`). Add-on module `portal_evidence` (v1363): the existing Client Portal menus now show only when the organisation has the module (`menu_items.module_code`). Evidence, Sign-off, Reports, Risks & issues and Activity are tabs on the portal page, not menu items. The guest page is public and has no menu.

```text
Platform
├── Project Setup › Project Settings
│   └── Client Portal (existing, now module-gated, v1371) → §2 Project Setup, under Project Settings (same keys as Regional & Format) — /pm/settings/client-portal
│       ├── portal page (tabs: Evidence · Sign-off · Reports · Risks & issues · Activity · Audit details) — /pm/settings/client-portal/:portal
│       ├── guests (invite, renew, revoke) — …/:portal/guests
│       └── evidence item — …/:portal/evidence/new, …/:portal/evidence/:ref, …/:portal/evidence/:ref/edit
└── PMO Administration
    └── Client Portals (existing, now module-gated, v1371) → § Organisation zone — /pmo/admin/client-portals (same portal, guests and evidence pages)
        └── Portal settings (v1371, button on the list, not a menu item) — /pmo/admin/client-portals/settings

Public (no sign-in, no menu)
└── Guest portal (v1371: emailed code, branding, overview, milestones, evidence, invoices, risks & issues, reports, sign-off) — /portal/:slug

Simulator
└── Client Portal (v1371, new menu item) → §2 Project Setup — /simulator/pm/settings/client-portal
    ├── address moved (v1734, gate PE-01 fix) — /simulator/practice-client-portal; the old address redirects there
    ├── portal page (tabs as Platform, no Activity; "View as client") — …/:portal, …/:portal/preview
    ├── guests (no emails) — …/:portal/guests
    └── evidence item — …/:portal/evidence/new, …/:portal/evidence/:ref, …/:portal/evidence/:ref/edit

Admin
└── System › Portal Defaults (Admin v289) — /system/portal-defaults
```

# 35. Donor and grant reporting pack (v1372)

Additive entries (PRD `projectprd/v1372_donor_grant_reporting_pack_PRD.md`). Add-on module `donor_reporting` (v1363): the menus show only when the organisation has the module (`menu_items.module_code`). Grant set-up, the reporting calendar and each report are pages under Donor Reports, not menu items. Published reports appear on the client / donor portal's Reports section (v1371).

```text
Platform
├── Donor Reports (v1372) → footer Reports, after Status updates (same placement keys as Status updates) — /pm/reporting/donor-reports
│   ├── tabs: Reports · Grant set-up · Calendar (?tab=)
│   ├── grant set-up — …/grants/new?grant=<grant>, …/grants/:grant, …/grants/:grant/edit
│   └── report (sign-offs, correction, publish to portal, donor workbook, Audit details) — …/:report, …/:report/edit
└── PMO Administration
    ├── Donor Report Templates (v1372) → § Organisation zone, beside Client Portals — /pmo/admin/donor-report-templates (…/create, …/:id, …/:id/edit)
    └── Donor Reporting Overview (v1372) → §9 Money & Resources (pmo_oversight, programme, portfolio) — /pmo/oversight/donor-reporting (organisation settings card for PMO admins)

Simulator
├── Donor Reports (v1372, practice donor returns or accepts each report), after Status updates — /simulator/practice-donor-reports (same pages as Platform)
└── Report templates (v1372, link on Donor Reports) — /simulator/practice-donor-report-templates

Admin
└── System › Donor Reporting Defaults (Admin v290) — /system/donor-reporting-defaults
```

# 36. Simulator for training buyers (v1373)

Additive entries (PRD `projectprd/v1373_simulator_training_buyers_PRD.md`). Simulator only; add-on module `sim_training_buyers` (v1363), switched on by Admin's module flag. Cohorts, assignments, learner pages, buying seats, inviting and My training are pages under Training team, not menu items. The old Team Seats dashboard and Certificate Administration routes redirect to Training team; the Certificate Administration menu row is hidden (v1744).

```text
Simulator
└── Training team (v1373) → 1 Home, after Certificates (pm, team and every placement key Donor Reports uses) — /simulator/practice-training-team
    ├── tabs: Cohorts · Learners · Assignments · Seats and instructors (owner) · Certificates to confirm (?tab=, ?team=)
    ├── cohort (Audit details) — …/cohorts/new?team=, …/cohorts/:ref, …/cohorts/:ref/edit
    ├── assignment (learning path or scenario, due date, Audit details) — …/assignments/new?cohort=, …/assignments/:ref, …/assignments/:ref/edit
    ├── learner (competencies, runs, certificates, revoke) — …/learners/:seatId
    ├── buy / renew / add seats (Paynow) — …/buy (?action=renew|add_seats&team=)
    ├── invite many (xlsx / csv / json template with legend) — …/invite
    ├── instructor invitation — …/instructor?token=
    └── My training (assignments, competence, certificate requests, certificates) — …/my, printable certificate …/my/certificates/:number
Public (no sign-in)
└── Certificate check (v1373) — /verify, /verify/:number

Admin
└── System › Training Teams (Admin v291) — /system/training-teams (Teams · Defaults · Audit); AI › Assessor scenario: competency per criterion
```

# 37. Accounting export (v1374)

Additive entries (PRD `projectprd/v1374_accounting_export_PRD.md`). Add-on module `accounting_export` (v1363): the menus show only when the organisation has the module (`menu_items.module_code`). Records, files, connections, mapping, settings and the practice ledger are tabs of one Accounting page, not menu items. The project ledger (Project billing), the invoice's ledger status, the client's ledger contact and the From ledger note on Actual costs are sections of existing pages.

```text
Platform
└── Accounting (v1374) → §9 Money & Resources (pm, pmo_oversight, programme, portfolio; granted to Finance / Billing, Finance, PMO admin, account owner) — /platform/billing/accounting
    ├── tabs: Records · Files · Connections · Mapping · Settings (?tab=, ?status=, ?connection=)
    └── ledger sign-in return page — /platform/billing/accounting/connected
Simulator
└── Accounting (v1374) → §9 Money & Resources (same placement keys; all Simulator roles) — /simulator/billing/accounting
    └── tabs: Records · Practice ledger · Mapping · Files

Admin
└── System › Accounting Export (Admin v292) — /system/accounting-export (Health · Defaults · Audit)
```

# 38. Tracker sync (v1375)

Additive entries (PRD `projectprd/v1375_tracker_sync_PRD.md`). Add-on module `tracker_sync` (v1363): the menus show only when the organisation has the module (`menu_items.module_code`). Link, Send tasks, Sync log and the practice board are tabs of one Tracker sync page, not menu items. The task page's tracker chip, "Managed in tracker" fields and Unlink button are sections of the existing task page. Government pack modules (module 10) were skipped by owner decision 2027-01-01.

```text
Platform
├── Organisation › Integrations & Security › Tracker sync (v1375) → §2 Project Setup, after API keys (pm, pmo_oversight, pmo_organisation; PMO admin, account owner) — /platform/organisation/integrations/tracker-sync
│   └── Jira sign-in return page — /platform/organisation/integrations/tracker-sync/connected
└── Tracker sync (v1375) → §4 Plan & Schedule, after Quantitative analysis (pm, team, team_member) — /pm/tracker-sync
    └── tabs: Link · Send tasks · Sync log (?projectId=, ?tab=)
Simulator
└── Tracker sync (v1375) → §4 Plan & Schedule (same placement keys; all Simulator roles) — /simulator/practice-tracker-sync
    └── tabs: Link · Send tasks · Practice board · Sync log
Planner
├── Settings › Tracker sync (v1375) — /app/settings/integrations/tracker-sync
└── Schedule › Tracker sync (v1375) — /app/schedule/tracker-sync

Admin
└── System › Tracker Sync (Admin v293) — /system/tracker-sync (Health · Defaults · Audit)
```
