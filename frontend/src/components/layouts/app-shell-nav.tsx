import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { AsideItem, IconName } from '@tuwibu/fluentkit-react';

// fk Aside nav model. Keys ARE route paths (so onSelect → navigate(key) and activeKey = best
// matching pathname).

export interface NavNode {
  key: string;
  labelKey: string; // i18n key
  icon?: IconName;
  iconColor?: string;
}

export const NAV: NavNode[] = [
  { key: '/profiles', labelKey: 'nav.profiles', icon: 'users', iconColor: '#8b5cf6' },
  { key: '/proxies', labelKey: 'nav.proxies', icon: 'monitoring', iconColor: '#22c55e' },
  { key: '/groups', labelKey: 'nav.groups', icon: 'groups', iconColor: '#6b7280' },
  { key: '/browsers', labelKey: 'nav.browsers', icon: 'columns-3', iconColor: '#0ea5e9' },
  { key: '/settings', labelKey: 'nav.settings', icon: 'settings', iconColor: '#6b7280' },
];

// Routes that have a title but no rail item; `parent` is the rail item shown as the breadcrumb section.
const SUB_ROUTES: Array<NavNode & { parent: string }> = [
  { key: '/profiles/trash', labelKey: 'nav.trash', parent: '/profiles' },
];

function longestMatch<T extends { key: string }>(nodes: T[], pathname: string): T | undefined {
  return nodes
    .filter((n) => pathname === n.key || pathname.startsWith(n.key + '/'))
    .sort((a, b) => b.key.length - a.key.length)[0];
}

/** The rail item whose route best matches the pathname (longest prefix wins). */
export function activeKeyForPath(pathname: string): string | undefined {
  return longestMatch(NAV, pathname)?.key;
}

/** i18n key for the titlebar: the label of the best-matching route (sub-routes included). */
export function navTitleKeyForPath(pathname: string): string {
  return longestMatch([...NAV, ...SUB_ROUTES], pathname)?.labelKey ?? '';
}

/** i18n key of the breadcrumb section (the rail item a sub-route hangs under). Empty for rail routes. */
export function navSectionKeyForPath(pathname: string): string {
  const sub = longestMatch(SUB_ROUTES, pathname);
  return NAV.find((n) => n.key === sub?.parent)?.labelKey ?? '';
}

/** Translated fk AsideItem list. */
export function useAsideItems(): AsideItem[] {
  const { t } = useTranslation();
  return useMemo(
    () => NAV.map((n): AsideItem => ({ key: n.key, label: t(n.labelKey), icon: n.icon, iconColor: n.iconColor })),
    [t],
  );
}
