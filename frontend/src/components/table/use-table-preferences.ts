import { useCallback, useState } from 'react';

const STORAGE_PREFIX = 'gologin:table-sizing:';

function read(tableId: string): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + tableId);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function write(tableId: string, sizing: Record<string, number>): void {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + tableId, JSON.stringify(sizing));
  } catch {
    // Storage unavailable or full: widths just will not persist.
  }
}

/** Column widths of one table, persisted in localStorage under `tableId`. */
export function useColumnSizing(tableId: string) {
  const [columnSizing, setState] = useState<Record<string, number>>(() => read(tableId));

  const onColumnSizingChange = useCallback(
    (next: Record<string, number>) => {
      setState(next);
      write(tableId, next);
    },
    [tableId],
  );

  const resetColumnSizing = useCallback(() => {
    setState({});
    write(tableId, {});
  }, [tableId]);

  return { columnSizing, onColumnSizingChange, resetColumnSizing };
}
