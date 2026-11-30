/**
 * v1362 (CLAUDE.md rule 81 / owner decision Q1): rows of the PMO configuration lists with no organisation
 * (account_id null) are shared system defaults used by every organisation. Only the Admin app changes them;
 * the database refuses an edit or delete from an organisation, so the pages explain that instead.
 */
export const SHARED_SYSTEM_ROW_MESSAGE =
  'This is a shared default used by all organisations, so it cannot be changed here. Add your own item instead.'

/** True only when the row is loaded with its organisation column and that column is empty. */
export function isSharedSystemRow(row) {
  return Boolean(row) && Object.prototype.hasOwnProperty.call(row, 'account_id') && row.account_id === null
}
