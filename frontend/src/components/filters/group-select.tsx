import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Select, type ControlSize, type Option } from '@tuwibu/fluentkit-react';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';

/** All groups (id, name, color, profileCount). Shared cache entry: invalidate `queryKeys.groups` after any group/profile change. */
export function useGroups() {
  return useQuery({ queryKey: queryKeys.groups, queryFn: () => api.ListGroups() });
}

export interface GroupSelectProps {
  /** Selected group id; null/undefined = none. */
  value: number | null | undefined;
  onChange: (id: number | null) => void;
  placeholder?: string;
  disabled?: boolean;
  size?: ControlSize;
  /** Explicit trigger width (toolbar use). */
  width?: number | string;
  /** `filter` = toolbar chip (default); `form` = full-width form control. */
  variant?: 'filter' | 'form';
  allowClear?: boolean;
}

/**
 * Searchable group picker (colour dot + profile count). Toolbar filter by default; `variant="form"`
 * stretches it for dialogs. Group ids are numbers; "no group" is `null` here (0 on the Go side).
 */
export function GroupSelect({
  value,
  onChange,
  placeholder,
  disabled = false,
  size,
  width,
  variant = 'filter',
  allowClear = true,
}: GroupSelectProps) {
  const { t } = useTranslation();
  const { data, isLoading } = useGroups();

  const options = useMemo<Option[]>(
    () => (data ?? []).map((g) => ({ value: g.id, label: g.name, color: g.color || undefined, count: g.profileCount })),
    [data],
  );

  return (
    <Select
      showSearch
      allowClear={allowClear}
      size={size}
      width={width}
      block={variant === 'form'}
      popupMinWidth={220}
      variant={variant === 'filter' ? 'filter' : 'default'}
      disabled={disabled}
      placeholder={placeholder ?? t('profiles.filter.group')}
      aria-label={placeholder ?? t('profiles.filter.group')}
      options={options}
      loading={isLoading}
      value={value ?? null}
      onChange={(v) => onChange(v == null ? null : Number(v))}
    />
  );
}
