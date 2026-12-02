import type { TFunction } from 'i18next';
import type { ColumnType } from '@tuwibu/fluentkit-react';
import type { Profile } from '../../hooks/use-profiles';
import { ActionsCell, GroupCell, NameCell, ProfileProxyCell, StatusCell, TagsCell } from './profile-cells';

export interface ProfileRowHandlers {
  onOpen: (id: number) => void;
  onClose: (id: number) => void;
  onFocus: (id: number) => void;
  onEdit: (p: Profile) => void;
  onRegenerate: (p: Profile) => void;
  onTrash: (p: Profile) => void;
}

const formatDate = (ms: number | null | undefined) => (ms ? new Date(ms).toLocaleString() : '-');

/** Columns of the active profile list. Handlers must be referentially stable (see ProfileTable). */
export function buildProfileColumns(t: TFunction, h: ProfileRowHandlers): ColumnType<Profile>[] {
  return [
    { key: 'name', title: t('profiles.col.name'), width: 220, maxWidth: 480, render: (_v, p) => <NameCell profile={p} /> },
    { key: 'group', title: t('profiles.col.group'), width: 150, responsive: 'md', render: (_v, p) => <GroupCell groupId={p.groupId} /> },
    { key: 'tags', title: t('profiles.col.tags'), width: 180, responsive: 'lg', render: (_v, p) => <TagsCell tags={p.tags} /> },
    { key: 'proxy', title: t('profiles.col.proxy'), width: 240, responsive: 'md', render: (_v, p) => <ProfileProxyCell profile={p} /> },
    {
      key: 'version',
      title: t('profiles.col.version'),
      width: 130,
      responsive: 'lg',
      render: (_v, p) => p.browserVersion || t('profiles.version.latest'),
    },
    { key: 'status', title: t('profiles.col.status'), width: 150, render: (_v, p) => <StatusCell id={p.id} /> },
    {
      key: 'lastOpenedAt',
      title: t('profiles.col.lastOpened'),
      width: 160,
      responsive: 'lg',
      render: (_v, p) => formatDate(p.lastOpenedAt),
    },
    {
      key: 'actions',
      title: t('profiles.col.actions'),
      width: 270,
      fixed: 'right',
      resizable: false,
      render: (_v, p) => <ActionsCell profile={p} {...h} />,
    },
  ];
}

/** Columns of the trash list (read-only). */
export function buildTrashColumns(t: TFunction): ColumnType<Profile>[] {
  return [
    { key: 'name', title: t('profiles.col.name'), width: 240, render: (_v, p) => <NameCell profile={p} /> },
    { key: 'group', title: t('profiles.col.group'), width: 150, responsive: 'md', render: (_v, p) => <GroupCell groupId={p.groupId} /> },
    { key: 'tags', title: t('profiles.col.tags'), width: 180, responsive: 'lg', render: (_v, p) => <TagsCell tags={p.tags} /> },
    { key: 'deletedAt', title: t('profiles.col.deletedAt'), width: 170, render: (_v, p) => formatDate(p.deletedAt) },
  ];
}
