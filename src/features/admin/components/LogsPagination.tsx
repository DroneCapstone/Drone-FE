import { OperatorPagination } from '../../operator/components/OperatorPagination';

/** Server-paged logs must use the server's total, not the number of loaded rows. */
export function LogsPagination({ page, pageSize, total, loading, onPageChange }: {
  page: number;
  pageSize: number;
  total: number;
  loading: boolean;
  onPageChange: (page: number) => void;
}) {
  return <OperatorPagination currentPage={page} pageSize={pageSize} totalItems={total}
    onPageChange={next => { if (!loading) onPageChange(next); }} itemLabel="records" />;
}
