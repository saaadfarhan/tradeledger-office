"use client"

import * as React from "react"
import { Mdl2Icon } from "@/components/ui/mdl2-icon"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { readTablePageSize, TABLE_PAGE_SIZE_EVENT } from "@/lib/preferences"
import { compareTableText } from "@/lib/table-sort"
import { HighlightedText } from "@/components/ui/highlighted-text"

function rowText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(rowText).join(" ")
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return rowText(node.props.children)
  return ""
}

function isEmptyState(row: React.ReactNode) {
  if (!React.isValidElement<{ children?: React.ReactNode }>(row)) return false
  const cells = React.Children.toArray(row.props.children)
  return cells.length === 1
    && React.isValidElement<{ colSpan?: number }>(cells[0])
    && cells[0].props.colSpan !== undefined
}

function isPinnedSummaryRow(row: React.ReactNode) {
  return React.isValidElement<Record<string, unknown>>(row) && row.props["data-summary-row"] === "true"
}

type TableSort = { key: string; direction: "asc" | "desc" }
const TableSortContext = React.createContext<{
  sort: TableSort | null
  onSort: (key: string) => void
}>({ sort: null, onSort: () => {} })

function Table({
  className,
  children,
  managed = true,
  filterable = managed,
  tableContainerClassName,
  toolbarStart,
  renderSummary,
  sortScope,
  defaultSort,
  sorting = true,
  preserveOrder = false,
  sortWithinSingleGroup = false,
  sortGroupsByColumn,
  groupStartIndices = [],
  suppressRepeatedColumns = [],
  onOrderedRowKeysChange,
  ...props
}: React.ComponentProps<"table"> & {
  managed?: boolean;
  filterable?: boolean;
  tableContainerClassName?: string;
  toolbarStart?: React.ReactNode;
  renderSummary?: (matchingRowKeys: string[]) => React.ReactNode;
  sortScope?: string;
  defaultSort?: TableSort;
  sorting?: boolean;
  preserveOrder?: boolean;
  sortWithinSingleGroup?: boolean;
  sortGroupsByColumn?: string;
  groupStartIndices?: number[];
  suppressRepeatedColumns?: string[];
  onOrderedRowKeysChange?: (orderedRowKeys: string[]) => void;
}) {
  const [filter, setFilter] = React.useState("")
  const [page, setPage] = React.useState(0)
  const [pageSize, setPageSize] = React.useState(readTablePageSize)
  const effectiveSorting = managed && sorting && !preserveOrder
  const storageKey = sortScope ? `purchase-sale-table-sort:${sortScope}` : null
  const [sort, setSort] = React.useState<TableSort | null>(() => {
    if (!effectiveSorting) return null
    if (!storageKey) return defaultSort ?? null
    try {
      const saved = window.sessionStorage.getItem(storageKey)
      if (saved) return JSON.parse(saved) as TableSort
    } catch {}
    return defaultSort ?? null
  })
  React.useEffect(() => {
    const handlePageSizeChange = (event: Event) => {
      const nextPageSize = (event as CustomEvent<number>).detail
      if (Number.isInteger(nextPageSize) && nextPageSize > 0) {
        setPageSize(nextPageSize)
        setPage(0)
      }
    }
    window.addEventListener(TABLE_PAGE_SIZE_EVENT, handlePageSizeChange)
    return () => window.removeEventListener(TABLE_PAGE_SIZE_EVENT, handlePageSizeChange)
  }, [])
  const findBody = (node: React.ReactNode): React.ReactElement<{ children?: React.ReactNode }> | undefined => {
    let found: React.ReactElement<{ children?: React.ReactNode }> | undefined
    React.Children.forEach(node, (child) => {
      if (!React.isValidElement<{ children?: React.ReactNode }>(child)) return
      if (child.type === TableBody) found = child
      else found = findBody(child.props.children) ?? found
    })
    return found
  }
  const bodyElement = React.useMemo(() => findBody(children), [children])
  const bodyRows = React.useMemo(() => bodyElement ? React.Children.toArray(bodyElement.props.children) : [], [bodyElement])
  const pinnedSummaryRows = React.useMemo(() => bodyRows.filter(isPinnedSummaryRow), [bodyRows])
  const dataRows = React.useMemo(() => bodyRows.filter((row) => !isEmptyState(row) && !isPinnedSummaryRow(row)), [bodyRows])
  const emptyRow = React.useMemo(() => bodyRows.find(isEmptyState), [bodyRows])
  const rowKey = (row: React.ReactNode) => {
    if (React.isValidElement(row) && row.key != null) {
      const key = String(row.key)
      if (key.startsWith(".$")) return key.slice(2)
      return key.startsWith(".") ? key.slice(1) : key
    }
    return rowText(row)
  }
  const summaryRowKey = (row: React.ReactNode) => {
    if (React.isValidElement<Record<string, unknown>>(row)) {
      const key = row.props["data-summary-key"]
      if (typeof key === "string") return key
    }
    return rowKey(row)
  }
  // Some tables render each record as a keyed Fragment containing several
  // related rows. Sort the record using the cells from its first row so the
  // related rows stay together while the record order changes.
  const cellsForRow = (row: React.ReactNode): React.ReactNode[] => {
    if (!React.isValidElement<{ children?: React.ReactNode }>(row)) return []
    if (row.type === TableRow) return React.Children.toArray(row.props.children)
    for (const child of React.Children.toArray(row.props.children)) {
      const cells = cellsForRow(child)
      if (cells.length) return cells
    }
    return []
  }
  const hasRowMarker = (row: React.ReactNode, marker: string): boolean => {
    if (!React.isValidElement<Record<string, unknown>>(row)) return false
    if (row.props[marker] === "true") return true
    return React.Children.toArray(row.props.children as React.ReactNode).some((child) => hasRowMarker(child, marker))
  }
  const isSummaryGroupEnd = (row: React.ReactNode) => hasRowMarker(row, "data-summary-group-end")
  const isGroupStartRow = (row: React.ReactNode) => hasRowMarker(row, "data-group-start")
  const findHeaders = (): Array<{ key: string; index: number; sortable: boolean }> => {
    const headers: Array<{ key: string; index: number; sortable: boolean }> = []
    const visit = (node: React.ReactNode) => {
      React.Children.forEach(node, (child) => {
        if (!React.isValidElement<Record<string, unknown>>(child)) return
        if (child.type === TableHeader) {
          React.Children.forEach(child.props.children, (headerRow) => {
            if (!React.isValidElement<Record<string, unknown>>(headerRow)) return
            let index = 0
            React.Children.forEach(headerRow.props.children, (head) => {
              if (React.isValidElement<Record<string, unknown>>(head) && head.type === TableHead) {
                const key = rowText(head.props.children as React.ReactNode).trim()
                headers.push({
                  key,
                  index,
                  sortable: effectiveSorting && Boolean(key) && head.props.sortable !== false && !/^actions?$|^controls?$|^movement$/i.test(key),
                })
                index++
              }
            })
          })
        }
        visit(child.props.children as React.ReactNode)
      })
    }
    visit(children)
    return headers
  }
  const sortableHeaders = React.useMemo(findHeaders, [children, effectiveSorting])
  const resolveDefaultSort = (): TableSort | null => {
    if (defaultSort && sortableHeaders.some(({ key, sortable }) => sortable && key === defaultSort.key)) {
      return { ...defaultSort }
    }
    const dateHeader = sortableHeaders.find(({ key, sortable }) => sortable && /date|issued|created/i.test(key))
    return dateHeader ? { key: dateHeader.key, direction: "asc" } : null
  }
  const defaultResolvedSort = resolveDefaultSort()
  const isDefaultSort = sort
    ? Boolean(defaultResolvedSort && defaultResolvedSort.key === sort.key && defaultResolvedSort.direction === sort.direction)
    : defaultResolvedSort === null
  React.useEffect(() => {
    if (!effectiveSorting || !sortableHeaders.length) {
      if (sort) setSort(null)
      return
    }
    // A saved or previous sort key can disappear when the table's columns change
    // (for example when switching between reports). Fall back to the date column
    // instead of silently showing unsorted rows with no active indicator.
    if (sort && sortableHeaders.some(({ key, sortable }) => sortable && key === sort.key)) return
    setSort(resolveDefaultSort())
  }, [sortableHeaders, sort, effectiveSorting, defaultSort])
  const orderedRows = React.useMemo(() => {
    if (!effectiveSorting || !sort) return dataRows
    const header = sortableHeaders.find((candidate) => candidate.key === sort.key && candidate.sortable)
    if (!header) return dataRows
    if (groupStartIndices.length) {
      const starts = new Set(groupStartIndices.filter((index) => index >= 0 && index < dataRows.length))
      const groups: React.ReactNode[][] = []
      let group: React.ReactNode[] = []
      dataRows.forEach((row, index) => {
        if (starts.has(index) && group.length) {
          groups.push(group)
          group = []
        }
        group.push(row)
      })
      if (group.length) groups.push(group)
      const orderedGroups = groups.map((group) => {
        const startRows: React.ReactNode[] = []
        let startIndex = 0
        while (startIndex < group.length && isGroupStartRow(group[startIndex])) {
          startRows.push(group[startIndex])
          startIndex++
        }
        const remaining = group.slice(startIndex)
        const summaryRows = remaining.filter(isSummaryGroupEnd)
        const sortableRows = remaining.filter((row) => !isSummaryGroupEnd(row))
        sortableRows.sort((aRow, bRow) => compareTableText(
          rowText(cellsForRow(aRow)[header.index]),
          rowText(cellsForRow(bRow)[header.index]),
          sort.direction,
        ))
        return [...startRows, ...sortableRows, ...summaryRows]
      })
      if (sortWithinSingleGroup && header.key === sortGroupsByColumn) {
        orderedGroups.sort((a, b) => {
          const aRow = a.find((row) => !isSummaryGroupEnd(row)) ?? a[0]
          const bRow = b.find((row) => !isSummaryGroupEnd(row)) ?? b[0]
          if (!aRow || !bRow) return 0
          return compareTableText(
            rowText(cellsForRow(aRow)[header.index]),
            rowText(cellsForRow(bRow)[header.index]),
            sort.direction,
          )
        })
      }
      return orderedGroups.flat()
    }
    // Rows form a multi-row record only when they end with a summary marker.
    // Without markers every row is its own record; treating them as one group
    // would make sorting a no-op because there is only a single group to sort.
    const groups: React.ReactNode[][] = []
    if (dataRows.some(isSummaryGroupEnd)) {
      let group: React.ReactNode[] = []
      for (const row of dataRows) {
        group.push(row)
        if (isSummaryGroupEnd(row)) {
          groups.push(group)
          group = []
        }
      }
      if (group.length) groups.push(group)
    } else {
      for (const row of dataRows) groups.push([row])
    }
    if (sortWithinSingleGroup && groups.length === 1 && groups[0].some(isSummaryGroupEnd)) {
      const group = groups[0]
      const startRows: React.ReactNode[] = []
      let startIndex = 0
      while (startIndex < group.length && isGroupStartRow(group[startIndex])) {
        startRows.push(group[startIndex])
        startIndex++
      }
      const remaining = group.slice(startIndex)
      const summaryRows = remaining.filter(isSummaryGroupEnd)
      const sortableRows = remaining.filter((row) => !isSummaryGroupEnd(row))
      sortableRows.sort((aRow, bRow) => compareTableText(
        rowText(cellsForRow(aRow)[header.index]),
        rowText(cellsForRow(bRow)[header.index]),
        sort.direction,
      ))
      return [...startRows, ...sortableRows, ...summaryRows]
    }
    groups.sort((a, b) => {
      const aRow = a.find((row) => !isSummaryGroupEnd(row)) ?? a[0]
      const bRow = b.find((row) => !isSummaryGroupEnd(row)) ?? b[0]
      if (!aRow || !bRow) return 0
      return compareTableText(
        rowText(cellsForRow(aRow)[header.index]),
        rowText(cellsForRow(bRow)[header.index]),
        sort.direction,
      )
    })
    return groups.flat()
  }, [dataRows, effectiveSorting, sort, sortableHeaders, sortWithinSingleGroup, sortGroupsByColumn, groupStartIndices])
  const orderedRowKeys = React.useMemo(() => orderedRows.map(rowKey), [orderedRows])
  const orderedRowKeySignature = orderedRowKeys.join("\u0000")
  const onOrderedRowKeysChangeRef = React.useRef(onOrderedRowKeysChange)
  onOrderedRowKeysChangeRef.current = onOrderedRowKeysChange
  React.useEffect(() => {
    onOrderedRowKeysChangeRef.current?.(orderedRowKeySignature ? orderedRowKeySignature.split("\u0000") : [])
  }, [orderedRowKeySignature])
  const onSort = (key: string) => {
    const header = sortableHeaders.find((candidate) => candidate.key === key)
    if (!header?.sortable) return
    const next: TableSort = {
      key,
      direction: sort?.key === key && sort.direction === "asc" ? "desc" : "asc",
    }
    setSort(next)
    setPage(0)
    if (storageKey) {
      try { window.sessionStorage.setItem(storageKey, JSON.stringify(next)) } catch {}
    }
  }
  const resetSort = () => {
    setSort(resolveDefaultSort())
    setPage(0)
    if (storageKey) {
      try { window.sessionStorage.removeItem(storageKey) } catch {}
    }
  }
  const searchableRows = React.useMemo(() => orderedRows.map((row) => ({ row, text: rowText(row).toLowerCase() })), [orderedRows])
  const normalizedFilter = filter.trim().toLowerCase()
  const matching = React.useMemo(() => normalizedFilter
    ? searchableRows.filter(({ text }) => text.includes(normalizedFilter)).map(({ row }) => row)
    : orderedRows, [orderedRows, normalizedFilter, searchableRows])
  const hasSummaryGroups = matching.some(isSummaryGroupEnd)
  const matchingGroups = React.useMemo(() => {
    if (!hasSummaryGroups) return matching.map((row) => [row])
    const groups: React.ReactNode[][] = []
    let group: React.ReactNode[] = []
    for (const row of matching) {
      group.push(row)
      if (isSummaryGroupEnd(row)) {
        groups.push(group)
        group = []
      }
    }
    if (group.length) groups.push(group)
    return groups
  }, [matching, hasSummaryGroups])
  const pageCount = Math.max(1, Math.ceil(matchingGroups.length / pageSize))
  const currentPage = Math.min(page, pageCount - 1)
  const visibleRows = matchingGroups
    .slice(currentPage * pageSize, (currentPage + 1) * pageSize)
    .flat()
  const displayedRows = React.useMemo(() => {
    const highlight = (node: React.ReactNode): React.ReactNode => {
      if (typeof node === "string") return <HighlightedText text={node} query={filter} />
      if (Array.isArray(node)) return node.map((child, index) => <React.Fragment key={index}>{highlight(child)}</React.Fragment>)
      if (!React.isValidElement<{ children?: React.ReactNode }>(node) || node.props.children == null) return node
      return React.cloneElement(node, {}, highlight(node.props.children))
    }
    const highlightedRows = filter.trim() ? visibleRows.map((row) => {
      if (!React.isValidElement<{ children?: React.ReactNode }>(row) || row.type !== TableRow) return row
      const cells = React.Children.map(row.props.children, (cell) => {
        if (!React.isValidElement<{ children?: React.ReactNode }>(cell) || cell.type !== TableCell) return cell
        return React.cloneElement(cell, {}, highlight(cell.props.children))
      })
      return React.cloneElement(row, {}, cells)
    }) : visibleRows
    if (!suppressRepeatedColumns.length) return highlightedRows
    const previousValues = new Map<string, string>()
    return highlightedRows.map((row) => {
      if (!React.isValidElement<{ children?: React.ReactNode; "data-group-start"?: string }>(row) || row.type !== TableRow) {
        if (isSummaryGroupEnd(row)) previousValues.clear()
        return row
      }
      // A marked group start introduces a new record identity (for example an
      // opening balance row), so values from the previous group must not hide
      // this row's brand, category, or item.
      if (row.props["data-group-start"] === "true") previousValues.clear()
      let cellIndex = 0
      const cells = React.Children.map(row.props.children, (cell) => {
        if (!React.isValidElement<Record<string, unknown>>(cell) || cell.type !== TableCell) return cell
        const column = sortableHeaders.find((header) => header.index === cellIndex)?.key
        cellIndex++
        if (!column || !suppressRepeatedColumns.includes(column)) return cell
        const value = rowText(cell.props.children as React.ReactNode)
        if (!value) return cell
        const previous = previousValues.get(column)
        previousValues.set(column, value)
        return value === previous
          ? React.cloneElement(cell as React.ReactElement<{ children?: React.ReactNode }>, {}, null)
          : cell
      })
      if (isSummaryGroupEnd(row)) previousValues.clear()
      return React.cloneElement(row, {}, cells)
    })
  }, [visibleRows, suppressRepeatedColumns, sortableHeaders, filter])
  const noMatchRow = normalizedFilter && dataRows.length > 0 && matching.length === 0
    ? <TableRow><TableCell colSpan={Math.max(1, sortableHeaders.length)} className="h-20 text-center text-muted-foreground">No matching records. Clear the filter to see all records.</TableCell></TableRow>
    : null
  const transformed = (node: React.ReactNode): React.ReactNode => React.Children.map(node, (child) => {
    if (!React.isValidElement<{ children?: React.ReactNode }>(child)) return child
    if (child.type === TableBody) {
      const fallbackRow = noMatchRow ?? emptyRow
      const resultRows = matching.length
        ? displayedRows
        : fallbackRow ? [fallbackRow] : []
      return React.cloneElement(child, {}, [...resultRows, ...pinnedSummaryRows])
    }
    if (child.type === TableHeader) {
      const headerRows = React.Children.map(child.props.children, (headerRow) => {
        if (!React.isValidElement<{ children?: React.ReactNode }>(headerRow) || headerRow.type !== TableRow) return headerRow
        let index = 0
        const heads = React.Children.map(headerRow.props.children, (head) => {
          if (!React.isValidElement<Record<string, unknown>>(head) || head.type !== TableHead) return head
          const key = rowText(head.props.children as React.ReactNode).trim()
          const sortable = effectiveSorting && Boolean(key) && head.props.sortable !== false && !/^actions?$|^controls?$|^movement$/i.test(key)
          const cloned = React.cloneElement(head, { _sortKey: key, _sortIndex: index, _sortable: sortable })
          index++
          return cloned
        })
        return React.cloneElement(headerRow, {}, heads)
      })
      return React.cloneElement(child, {}, headerRows)
    }
    return React.cloneElement(child, {}, transformed(child.props.children))
  })
  const transformedHeaders = (node: React.ReactNode): React.ReactNode => React.Children.map(node, (child) => {
    if (!React.isValidElement<{ children?: React.ReactNode }>(child)) return child
    if (child.type === TableHeader) return transformed(child)
    return React.cloneElement(child, {}, transformedHeaders(child.props.children))
  })
  const from = visibleRows.length
    ? matchingGroups.slice(0, currentPage * pageSize).reduce((count, group) => count + group.length, 0) + 1
    : 0
  const to = visibleRows.length ? from + visibleRows.length - 1 : 0
  // Header behavior is shared by managed and caller-managed tables. Only body
  // sorting/filtering/pagination belongs to managed mode; skipping the header
  // transform hid sort affordances on report tables.
  const content = managed ? transformed(children) : transformedHeaders(children)
  return (
    <TableSortContext.Provider value={{ sort, onSort }}>
    <div className="flex w-full flex-col gap-3">
      {managed && <div className="flex flex-wrap items-center justify-between gap-2">
        {toolbarStart ?? (filterable ? <div className="relative min-w-48 flex-1 sm:max-w-sm"><Mdl2Icon name="search" className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" /><Input data-operator-search title="Focus search (Ctrl+F)" aria-label="Filter table rows" className="h-10 min-w-0 pl-10 focus-visible:ring-0" placeholder="Filter these records…" value={filter} onChange={(event) => { setFilter(event.target.value); setPage(0) }} /></div> : <span />)}
        <div className="flex flex-wrap items-center justify-end gap-2 text-sm text-muted-foreground">
          <span>{from}–{to} of {matching.length}</span>
          {effectiveSorting && sortableHeaders.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="Reset sort to default"
              title={defaultResolvedSort ? `Reset sort to default (${defaultResolvedSort.key} ${defaultResolvedSort.direction === "asc" ? "ascending" : "descending"})` : "Reset sort to default order"}
              disabled={isDefaultSort}
              onClick={resetSort}
            >
              <Mdl2Icon name="refresh" />
            </Button>
          )}
          <Button type="button" variant="outline" size="icon-sm" aria-label="Previous table page" disabled={currentPage === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}><Mdl2Icon name="chevronLeft" /></Button><span className="tabular-nums">{currentPage + 1} / {pageCount}</span><Button type="button" variant="outline" size="icon-sm" aria-label="Next table page" disabled={currentPage + 1 >= pageCount} onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}><Mdl2Icon name="chevronRight" /></Button>
        </div>
      </div>}
      <div data-slot="table-container" className={cn("relative min-w-0 w-full overflow-x-auto rounded-none border-y border-[var(--table-border)]", tableContainerClassName)}><table data-slot="table" className={cn("w-full caption-bottom text-sm tabular-nums", className)} {...props}>{content}{managed && renderSummary ? <TableFooter>{renderSummary(matching.map(summaryRowKey))}</TableFooter> : null}</table></div>    </div>
    </TableSortContext.Provider>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("sticky top-0 z-10 [&_tr]:border-b [&_tr]:border-border", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "border-t bg-muted/50 font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b transition-colors hover:bg-muted/50 has-aria-expanded:bg-muted/50 data-[state=selected]:bg-accent data-[state=selected]:text-accent-foreground data-[state=selected]:shadow-[inset_3px_0_0_var(--primary)] data-[state=selected]:hover:bg-accent",
        className
      )}
      {...props}
    />
  )
}

function TableHead({
  className,
  onClick,
  sortable: sortableProp,
  _sortKey,
  _sortIndex,
  _sortable,
  ...props
}: React.ComponentProps<"th"> & {
  sortable?: boolean
  _sortKey?: string
  _sortIndex?: number
  _sortable?: boolean
}) {
  const { sort, onSort } = React.useContext(TableSortContext)
  const sortable = _sortable ?? sortableProp !== false
  const sortKey = _sortKey
  const active = Boolean(sortKey && sort?.key === sortKey)
  const ariaSort = active
    ? sort?.direction === "asc" ? "ascending" as const : "descending" as const
    : "none" as const
  const content = (
    <span className="inline-flex items-center gap-1">
      {props.children}
      {sortable && sortKey && (
        <span className={cn("inline-flex", active ? "text-primary" : "text-muted-foreground group-hover:text-foreground")} aria-hidden="true">
          {active
            ? sort?.direction === "asc" ? <Mdl2Icon name="chevronUp" /> : <Mdl2Icon name="chevronDown" />
            : <Mdl2Icon name="sort" />}
        </span>
      )}
    </span>
  )
  const sortHint = sortable && sortKey
    ? active
      ? `Sorted ${sort?.direction === "asc" ? "ascending" : "descending"} — click to reverse`
      : `Sort by ${sortKey}`
    : undefined
  return (
    <th
      data-slot="table-head"
      aria-sort={sortKey ? ariaSort : undefined}
      title={sortHint}
      className={cn(
        "group h-9 border-r border-[var(--table-border)] px-3 text-left align-middle font-semibold whitespace-nowrap last:border-r-0 [&:has([role=checkbox])]:pr-0",
        sortable && sortKey && "cursor-pointer select-none transition-colors hover:text-foreground",
        className
      )}
      {...props}
      onClick={sortable && sortKey ? (event) => {
        onClick?.(event)
        onSort(sortKey)
      } : onClick}
    >
      {sortKey ? content : props.children}
    </th>
  )
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "px-3 py-2 text-left align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
