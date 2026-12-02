import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import type { RowKeyValue, TableOnChange } from '@tuwibu/fluentkit-react';
import { useDebounceValue } from '@/hooks/use-debounce-value';
import { errorMessage } from '@/lib/api';
import { useColumnSizing } from './use-table-preferences';

export interface TablePageParams {
  /** 1-based page number. */
  current: number;
  pageSize: number;
  /** Debounced search text ('' = none). */
  search: string;
}

export interface TablePage<T> {
  data: T[];
  total: number;
}

export interface UseFkTableOptions<T> {
  /** Query key prefix; page/size/search/filters are appended. Keep it under ['profiles', ...] etc. so event-driven invalidation refreshes it. */
  queryKey: QueryKey;
  /** Stable id for persisting column widths. */
  tableId: string;
  fetchPage: (p: TablePageParams) => Promise<TablePage<T>>;
  /** Extra filter values: part of the query key; changing them resets to page 1. */
  filters?: Record<string, unknown>;
  defaultPageSize?: number;
}

/** Server-paged data engine for fk's `DataTable`: page, size, search, selection, column sizing. */
export function useFkTable<T>(options: UseFkTableOptions<T>) {
  const { queryKey, tableId, fetchPage, filters, defaultPageSize = 100 } = options;
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [search, setSearchRaw] = useState('');
  const [selectedRowKeys, setSelectedRowKeys] = useState<RowKeyValue[]>([]);
  const [columnVisibility, setColumnVisibility] = useState<Record<string, boolean>>({});
  const sizing = useColumnSizing(tableId);

  const debouncedSearch = useDebounceValue(search, 300);
  const filtersKey = useMemo(() => JSON.stringify(filters ?? {}), [filters]);

  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setPage(1);
    setSelectedRowKeys([]);
  }, [filtersKey]);

  const fullKey = useMemo(
    () => [...queryKey, { page, pageSize, search: debouncedSearch, filters: filtersKey }],
    [queryKey, page, pageSize, debouncedSearch, filtersKey],
  );

  const { data, isFetching, isPending, isError, error } = useQuery({
    queryKey: fullKey,
    queryFn: () => fetchPage({ current: page, pageSize, search: debouncedSearch }),
    placeholderData: keepPreviousData,
  });

  const dataSource = useMemo(() => data?.data ?? [], [data]);
  const total = data?.total ?? 0;

  // The last page vanished (rows deleted): step back instead of showing an empty table.
  useEffect(() => {
    if (data && data.data.length === 0 && data.total > 0 && page > 1) {
      setPage(Math.max(1, Math.ceil(data.total / pageSize)));
    }
  }, [data, page, pageSize]);

  const onChange: TableOnChange = useCallback((pg) => {
    if (pg.current) setPage(pg.current);
    if (pg.pageSize) setPageSize(pg.pageSize);
  }, []);

  const setSearch = useCallback((q: string) => {
    setSearchRaw(q);
    setPage(1);
  }, []);

  const reload = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey });
  }, [queryClient, queryKey]);

  const clearSelection = useCallback(() => setSelectedRowKeys([]), []);

  return {
    dataSource,
    total,
    isFetching,
    isPending,
    isError,
    errorText: isError ? errorMessage(error, '') : undefined,
    page,
    pageSize,
    onChange,
    search,
    setSearch,
    selectedRowKeys,
    setSelectedRowKeys,
    clearSelection,
    reload,
    columnVisibility,
    onColumnVisibilityChange: setColumnVisibility,
    ...sizing,
  };
}
