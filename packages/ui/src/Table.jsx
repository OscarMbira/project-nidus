import { forwardRef } from 'react'

/**
 * Accessible Table Component
 * Provides proper ARIA labels, semantic HTML, and accessibility features
 */

const Table = forwardRef(({ 
  children, 
  caption,
  className = '',
  ...props 
}, ref) => {
  return (
    <div className="overflow-x-auto">
      <table
        ref={ref}
        className={`min-w-full divide-y divide-gray-200 dark:divide-gray-700 ${className}`}
        role="table"
        {...props}
      >
        {caption && <caption className="sr-only">{caption}</caption>}
        {children}
      </table>
    </div>
  )
})

Table.displayName = 'Table'

const TableHeader = forwardRef(({ 
  children, 
  className = '',
  ...props 
}, ref) => {
  return (
    <thead
      ref={ref}
      className={`bg-gray-50 dark:bg-gray-700 ${className}`}
      {...props}
    >
      {children}
    </thead>
  )
})

TableHeader.displayName = 'TableHeader'

const TableBody = forwardRef(({ 
  children, 
  className = '',
  ...props 
}, ref) => {
  return (
    <tbody
      ref={ref}
      className={`bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700 ${className}`}
      {...props}
    >
      {children}
    </tbody>
  )
})

TableBody.displayName = 'TableBody'

const TableRow = forwardRef(({ 
  children, 
  className = '',
  isHeader = false,
  ...props 
}, ref) => {
  const Component = isHeader ? 'th' : 'tr'
  return (
    <Component
      ref={ref}
      className={`${className}`}
      {...props}
    >
      {children}
    </Component>
  )
})

TableRow.displayName = 'TableRow'

const TableHeaderCell = forwardRef(({ 
  children, 
  scope = 'col',
  className = '',
  sortable = false,
  sortDirection = null, // 'asc', 'desc', null
  onSort,
  // Call-site helpers — never forward to <th> (React DOM warnings fail the E2E crawl).
  label,
  sortKey: _sortKey,
  ...props 
}, ref) => {
  const isSortable = sortable || typeof onSort === 'function'
  const content = children ?? label
  return (
    <th
      ref={ref}
      scope={scope}
      className={`px-6 py-3 min-h-[44px] text-left text-xs font-medium text-gray-600 dark:text-gray-300 uppercase tracking-wider ${className} ${
        isSortable ? 'cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-600 select-none' : ''
      }`}
      onClick={isSortable && onSort ? () => onSort() : undefined}
      role={isSortable ? 'columnheader' : undefined}
      aria-sort={
        isSortable
          ? sortDirection === 'asc'
            ? 'ascending'
            : sortDirection === 'desc'
            ? 'descending'
            : 'none'
          : undefined
      }
      tabIndex={isSortable ? 0 : undefined}
      onKeyDown={isSortable && onSort ? (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSort()
        }
      } : undefined}
      {...props}
    >
      <div className="flex items-center gap-2">
        {content}
        {isSortable && (
          <span className="text-xs" aria-hidden="true">
            {sortDirection === 'asc' && '↑'}
            {sortDirection === 'desc' && '↓'}
            {!sortDirection && '⇅'}
          </span>
        )}
      </div>
    </th>
  )
})

TableHeaderCell.displayName = 'TableHeaderCell'

const TableRowNumberHeader = forwardRef(({ className = '', ...props }, ref) => {
  return (
    <th
      ref={ref}
      scope="col"
      aria-label="Row number"
      className={`w-12 min-w-[3rem] px-3 py-3 text-left text-xs font-medium text-gray-600 dark:text-gray-300 uppercase tracking-wider ${className}`}
      {...props}
    >
      #
    </th>
  )
})

TableRowNumberHeader.displayName = 'TableRowNumberHeader'

const TableRowNumberCell = forwardRef(({
  number,
  // Legacy aliases used by ProcessTemplateListPage — strip from the <td>.
  rowIndex,
  totalRows: _totalRows,
  children,
  className = '',
  ...props
}, ref) => {
  const display = number ?? (rowIndex != null ? rowIndex + 1 : children)
  return (
    <td
      ref={ref}
      aria-label={display != null && display !== '' ? `Row ${display}` : undefined}
      className={`w-12 min-w-[3rem] px-3 py-4 text-sm tabular-nums text-gray-600 dark:text-gray-300 ${className}`}
      {...props}
    >
      {display}
    </td>
  )
})

TableRowNumberCell.displayName = 'TableRowNumberCell'

const TableCell = forwardRef(({ 
  children, 
  className = '',
  // Strip non-DOM helpers if callers pass them through.
  rowIndex: _rowIndex,
  totalRows: _totalRows,
  sortKey: _sortKey,
  ...props 
}, ref) => {
  return (
    <td
      ref={ref}
      className={`px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white ${className}`}
      {...props}
    >
      {children}
    </td>
  )
})

TableCell.displayName = 'TableCell'

export {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHeaderCell,
  TableCell,
  TableRowNumberHeader,
  TableRowNumberCell,
}

