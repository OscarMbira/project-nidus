/**
 * v1361 — BulkEntityAdapter contract (JSDoc). Every first-wave entity implements this shape.
 *
 * @typedef {object} BulkColumnDef
 * @property {string} key
 * @property {string} [label]
 * @property {boolean} [required]
 * @property {string} [type]
 * @property {string[]|string} [allowed]
 * @property {string[]|string} [aliases]
 * @property {string} [description]
 * @property {string} [format_notes]
 * @property {string|number} [max_length]
 *
 * @typedef {object} BulkDryRunRowResult
 * @property {number} index
 * @property {'pass'|'fail'|'skip'} status
 * @property {string[]} [errors]
 * @property {string[]} [warnings]
 * @property {object} [normalized]
 * @property {'insert'|'update'|'skip'|null} [action]
 * @property {string} [matchKey]
 * @property {string} [existingId]
 *
 * @typedef {object} BulkCommitRowResult
 * @property {number} index
 * @property {'inserted'|'updated'|'skipped'|'fail'} status
 * @property {string} [recordId]
 * @property {string} [displayId]
 * @property {string} [error]
 *
 * @typedef {object} BulkEntityAdapter
 * @property {string} entityKey — stable id e.g. 'contacts', 'risks', 'charter_brief'
 * @property {string} label — human label
 * @property {string} [description]
 * @property {('platform'|'simulator'|'planner')[]} apps — apps that expose this step
 * @property {string} [checklistGroup] — people | projects | raid | schedule | documents | structured_docs
 * @property {BulkColumnDef[]} columns — rule 71 dictionary source
 * @property {string} [naturalKey] — column used for duplicate match (display id / code)
 * @property {(ctx: object) => Promise<boolean>} canCreate — D9 permission gate
 * @property {(ctx: object) => Promise<boolean>} [canUpdate]
 * @property {(row: object, ctx: object) => Promise<BulkDryRunRowResult>|BulkDryRunRowResult} validateRow
 * @property {(row: object, ctx: object) => Promise<{ id?: string, displayId?: string }|null>} [findExisting]
 * @property {(row: object, ctx: object, mode: string) => Promise<BulkCommitRowResult>} commitRow
 * @property {(ctx: object, file: File|Blob, meta?: object) => Promise<{ attached: number, orphans: string[] }>} [attachZip]
 * @property {BulkColumnDef[]} [documentFields] — for Fill-from-file single-record extract (D11)
 * @property {boolean} [singleRecord] — true for structured docs (one form, not multi-row)
 */

export const ADAPTER_CHECKLIST_GROUPS = Object.freeze({
  PEOPLE: 'people',
  PROJECTS: 'projects',
  RAID: 'raid',
  SCHEDULE: 'schedule',
  DOCUMENTS: 'documents',
  STRUCTURED_DOCS: 'structured_docs',
})
