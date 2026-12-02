import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';

/** Build-stamped app version from Go. Empty string until loaded / outside Wails. */
export function useAppVersion(): string {
  const { data } = useQuery({ queryKey: queryKeys.appVersion, queryFn: () => api.GetAppVersion(), staleTime: Infinity });
  return data ?? '';
}
