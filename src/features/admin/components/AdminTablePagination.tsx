import { useEffect, useState, type ReactNode } from 'react';
import { OperatorPagination, OPERATOR_PAGE_SIZE } from '../../operator/components/OperatorPagination';
import {
  Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious,
} from '@/components/shadcn/ui/pagination';

interface AdminTablePaginationProps {
  totalItems: number;
  filterKey?: string;
  showPagination?: boolean;
  children: (start: number, end: number) => ReactNode;
}

/** Paginate already-filtered rows; keep the footer outside the table scroll area. */
export function AdminTablePagination({ filterKey = '', ...props }: AdminTablePaginationProps) {
  return <LocalPage key={filterKey} {...props} />;
}

function LocalPage({ totalItems, showPagination = true, children }: Omit<AdminTablePaginationProps, 'filterKey'>) {
  const [page, setPage] = useState(1);
  const lastPage = Math.max(1, Math.ceil(totalItems / OPERATOR_PAGE_SIZE));
  const current = Math.min(page, lastPage);
  useEffect(() => { setPage(value => Math.min(value, lastPage)); }, [lastPage]);
  return <>
    {children((current - 1) * OPERATOR_PAGE_SIZE, current * OPERATOR_PAGE_SIZE)}
    {showPagination && <OperatorPagination currentPage={current} totalItems={totalItems} onPageChange={setPage} itemLabel="records" />}
  </>;
}

/** For offset endpoints that do not expose a trustworthy filtered total. */
export function AdminUnknownTotalPagination({ page, pageSize, rowCount, hasNext, onPageChange, itemLabel = 'records' }: {
  page: number;
  pageSize: number;
  rowCount: number;
  hasNext: boolean;
  onPageChange: (page: number) => void;
  itemLabel?: string;
}) {
  const start = rowCount ? (page - 1) * pageSize + 1 : 0;
  const end = rowCount ? (page - 1) * pageSize + rowCount : 0;
  return <div className="operator-pagination operator-pagination--technician">
    <span className="operator-pagination__summary">Showing {start}–{end} {itemLabel}</span>
    <Pagination aria-label={`${itemLabel} pagination`} className="operator-pagination__nav mx-0 w-auto justify-end">
      <PaginationContent className="gap-2">
        <PaginationItem><PaginationPrevious href={`#page-${Math.max(1, page - 1)}`} aria-disabled={page <= 1} tabIndex={page <= 1 ? -1 : undefined} className={`operator-pagination__link${page <= 1 ? ' pointer-events-none opacity-50' : ''}`} onClick={event => { event.preventDefault(); if (page > 1) onPageChange(page - 1); }} /></PaginationItem>
        <PaginationItem><PaginationLink href={`#page-${page}`} isActive className="operator-pagination__link" onClick={event => event.preventDefault()}>{page}</PaginationLink></PaginationItem>
        <PaginationItem><PaginationNext href={`#page-${page + 1}`} aria-disabled={!hasNext} tabIndex={!hasNext ? -1 : undefined} className={`operator-pagination__link${!hasNext ? ' pointer-events-none opacity-50' : ''}`} onClick={event => { event.preventDefault(); if (hasNext) onPageChange(page + 1); }} /></PaginationItem>
      </PaginationContent>
    </Pagination>
  </div>;
}
