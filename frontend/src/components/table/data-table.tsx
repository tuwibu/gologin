import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import {
  DataTable as FkDataTable,
  Empty,
  PrimaryAddButton,
  TrashToggle,
  type ColumnType,
  type RowKeyValue,
  type TableHandle,
} from '@tuwibu/fluentkit-react';
import { useTranslation } from 'react-i18next';
import { useFkTable, type UseFkTableOptions } from './use-fk-table';
import { useFitHeight } from './use-fit-height';

/** fk's default stops at 500; a few thousand local profiles fit one scrolling page. */
const PAGE_SIZE_OPTIONS = [50, 100, 250, 500, 1000, 2500, 5000];

export interface DataTableProps<T extends object> extends UseFkTableOptions<T> {
  columns: ColumnType<T>[];
  /** Field holding the unique numeric id. Default 'id'. */
  rowKey?: keyof T & string;
  searchPlaceholder?: string;
  /** Filter controls rendered in the toolbar (group/tag selects...). */
  filtersNode?: ReactNode;
  leadingActions?: ReactNode;
  addButton?: { label: string; onClick: () => void };
  trashToggle?: { isTrash: boolean; onToggle: (next: boolean) => void; label?: string };
  /** Shown in the bulk bar while rows are selected. Receives the selected ids across pages. */
  bulkActions?: (selectedIds: number[], clearSelection: () => void) => ReactNode;
  enableRowSelection?: boolean;
  emptyMessage?: ReactNode;
  onTotalChange?: (total: number) => void;
}

/**
 * Server-paged, virtualized table card: toolbar (refresh/search/filters/add), fk Table, bulk bar and
 * pagination. Rows scroll inside a frame capped to the room left in the window.
 */
export function DataTable<T extends object>(props: DataTableProps<T>) {
  const {
    columns,
    rowKey = 'id' as keyof T & string,
    searchPlaceholder,
    filtersNode,
    leadingActions,
    addButton,
    trashToggle,
    bulkActions,
    enableRowSelection = true,
    emptyMessage,
    onTotalChange,
    ...tableOptions
  } = props;
  const { t } = useTranslation();
  const fitRef = useFitHeight(true);
  const fkTableRef = useRef<TableHandle>(null);

  const table = useFkTable<T>(tableOptions);

  const onTotalChangeRef = useRef(onTotalChange);
  onTotalChangeRef.current = onTotalChange;
  const { total, isPending } = table;
  useEffect(() => {
    if (!isPending) onTotalChangeRef.current?.(total);
  }, [total, isPending]);

  const toolbarLabels = useMemo(
    () => ({
      refresh: t('table.refresh'),
      resetColumns: t('table.resetColumns'),
      searchPlaceholder: t('table.search'),
    }),
    [t],
  );
  const bulkLabels = useMemo(
    () => ({
      toolbar: t('table.bulkActions'),
      clear: t('table.clearSelection'),
      count: (n: number) => t('table.selected', { count: n }),
    }),
    [t],
  );

  const selectedIds = useMemo(() => table.selectedRowKeys.map(Number), [table.selectedRowKeys]);
  const { setSelectedRowKeys } = table;
  const onSelectionChange = useCallback((keys: RowKeyValue[]) => setSelectedRowKeys(keys), [setSelectedRowKeys]);

  return (
    <div ref={fitRef} className="app-data-table" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <FkDataTable<T>
        ref={fkTableRef}
        style={{ minHeight: 0 }}
        toolbar={{
          onRefresh: table.reload,
          isLoading: table.isFetching,
          searchMode: 'inline',
          searchValue: table.search,
          onSearchChange: table.setSearch,
          searchPlaceholder,
          onResetColumnSizing: () => {
            table.resetColumnSizing();
            fkTableRef.current?.autoFitColumns();
          },
          leadingActions,
          filters: filtersNode,
          trashToggle: trashToggle ? <TrashToggle {...trashToggle} /> : undefined,
          addComponent: addButton ? <PrimaryAddButton {...addButton} /> : undefined,
          labels: toolbarLabels,
        }}
        columns={columns}
        dataSource={table.dataSource}
        rowKey={rowKey}
        rowSelection={
          enableRowSelection
            ? { selectedRowKeys: table.selectedRowKeys, onChange: onSelectionChange }
            : undefined
        }
        pagination={{
          current: table.page,
          pageSize: table.pageSize,
          total: table.total,
          showSizeChanger: true,
          pageSizeOptions: PAGE_SIZE_OPTIONS,
        }}
        onChange={table.onChange}
        loading={table.isPending ? { mode: 'skeleton' } : false}
        error={table.isError || null}
        errorMessage={table.errorText || t('table.loadFailed')}
        onRetry={table.reload}
        empty={emptyMessage ?? <Empty title={t('table.emptyTitle')} description={t('table.emptyHint')} />}
        columnMenu
        columnDragReorder
        columnVisibility={table.columnVisibility}
        onColumnVisibilityChange={table.onColumnVisibilityChange}
        columnSizing={table.columnSizing}
        onColumnSizingChange={table.onColumnSizingChange}
        virtual={{ estimateRowHeight: 52, overscan: 10 }}
        bulkActions={bulkActions ? bulkActions(selectedIds, table.clearSelection) : undefined}
        bulkLabels={bulkLabels}
      />
    </div>
  );
}
