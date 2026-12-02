import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Tag, Tooltip, type Tone } from '@tuwibu/fluentkit-react';
import { LaunchButton, ProxyCell, parseProxyDisplay } from '@/components/table';
import { useGroups } from '@/components/filters/group-select';
import { Status } from '../../../../../bindings/gologin/pkg/profile/models.js';
import { useProfileStatus } from '../../hooks/profile-status-context';
import { useProxies, type Profile } from '../../hooks/use-profiles';

const MAX_VISIBLE_TAGS = 3;

export const NameCell = memo(function NameCell({ profile }: { profile: Profile }) {
  return (
    <div className="flex flex-col min-w-0 leading-tight">
      <span className="truncate" style={{ fontWeight: 600 }} title={profile.name}>
        {profile.name}
      </span>
      {profile.note && (
        <span className="truncate" style={{ fontSize: 12, color: 'var(--fk-muted)' }} title={profile.note}>
          {profile.note}
        </span>
      )}
    </div>
  );
});

export const GroupCell = memo(function GroupCell({ groupId }: { groupId: number | null }) {
  const { data: groups } = useGroups();
  const group = useMemo(() => groups?.find((g) => g.id === groupId), [groups, groupId]);
  if (!groupId || !group) return <span style={{ color: 'var(--fk-muted)' }}>-</span>;
  return (
    <span className="inline-flex items-center gap-1.5 min-w-0">
      <span
        aria-hidden="true"
        style={{ width: 8, height: 8, borderRadius: '50%', background: group.color || 'var(--fk-muted)', flexShrink: 0 }}
      />
      <span className="truncate">{group.name}</span>
    </span>
  );
});

export const TagsCell = memo(function TagsCell({ tags }: { tags: string[] | null }) {
  if (!tags || tags.length === 0) return <span style={{ color: 'var(--fk-muted)' }}>-</span>;
  const extra = tags.length - MAX_VISIBLE_TAGS;
  return (
    <span className="inline-flex items-center gap-1 min-w-0 overflow-hidden" title={tags.join(', ')}>
      {tags.slice(0, MAX_VISIBLE_TAGS).map((tag) => (
        <Tag key={tag}>{tag}</Tag>
      ))}
      {extra > 0 && <Badge>+{extra}</Badge>}
    </span>
  );
});

export const ProfileProxyCell = memo(function ProfileProxyCell({ profile }: { profile: Profile }) {
  const { data: proxies } = useProxies();
  const saved = useMemo(
    () => (profile.proxyId ? proxies?.find((p) => p.id === profile.proxyId) : undefined),
    [proxies, profile.proxyId],
  );
  if (saved) return <ProxyCell scheme={saved.scheme} address={saved.address} country={saved.country} />;
  if (profile.proxyStr) {
    const { scheme, address } = parseProxyDisplay(profile.proxyStr);
    return <ProxyCell scheme={scheme} address={address} />;
  }
  return <ProxyCell />;
});

const STATUS_TONE: Record<string, Tone> = {
  [Status.StatusIdle]: 'default',
  [Status.StatusLoading]: 'warning',
  [Status.StatusDownloading]: 'primary',
  [Status.StatusRunning]: 'success',
  [Status.StatusClosing]: 'warning',
  [Status.StatusError]: 'destructive',
};

export const StatusCell = memo(function StatusCell({ id }: { id: number }) {
  const { t } = useTranslation();
  const rt = useProfileStatus(id);
  const status = rt?.status ?? Status.StatusIdle;
  const badge = (
    <Badge dot tone={STATUS_TONE[status] ?? 'default'}>
      {t(`profiles.status.${status}`)}
    </Badge>
  );
  if (status === Status.StatusError && rt?.error) return <Tooltip content={rt.error}>{badge}</Tooltip>;
  return badge;
});

interface ActionsCellProps {
  profile: Profile;
  onOpen: (id: number) => void;
  onClose: (id: number) => void;
  onFocus: (id: number) => void;
  onEdit: (p: Profile) => void;
  onRegenerate: (p: Profile) => void;
  onTrash: (p: Profile) => void;
}

/** Open/Close (+ cancel while starting), Focus, Edit, Regenerate fingerprint, Trash. */
export const ActionsCell = memo(function ActionsCell({
  profile,
  onOpen,
  onClose,
  onFocus,
  onEdit,
  onRegenerate,
  onTrash,
}: ActionsCellProps) {
  const { t } = useTranslation();
  const status = useProfileStatus(profile.id)?.status;
  const running = status === Status.StatusRunning;
  const starting = status === Status.StatusLoading || status === Status.StatusDownloading;
  const closing = status === Status.StatusClosing;
  // A tracked profile (anything but idle/error) cannot be regenerated or trashed.
  const busy = status !== undefined && status !== Status.StatusError;

  return (
    <div className="flex items-center gap-1">
      <LaunchButton
        running={running}
        loading={starting || closing}
        onLaunch={() => onOpen(profile.id)}
        onStop={() => onClose(profile.id)}
      />
      {starting && (
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          icon="x"
          title={t('profiles.actions.cancel')}
          aria-label={t('profiles.actions.cancel')}
          onClick={() => onClose(profile.id)}
        />
      )}
      {running && (
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          icon="eye"
          title={t('profiles.actions.focus')}
          aria-label={t('profiles.actions.focus')}
          onClick={() => onFocus(profile.id)}
        />
      )}
      <Button
        variant="ghost"
        size="sm"
        iconOnly
        icon="edit"
        title={t('common.edit')}
        aria-label={t('common.edit')}
        onClick={() => onEdit(profile)}
      />
      <Button
        variant="ghost"
        size="sm"
        iconOnly
        icon="rotate-ccw"
        disabled={busy}
        title={t('profiles.actions.regenerate')}
        aria-label={t('profiles.actions.regenerate')}
        onClick={() => onRegenerate(profile)}
      />
      <Button
        variant="ghost"
        size="sm"
        iconOnly
        danger
        icon="trash"
        disabled={busy}
        title={t('profiles.actions.trash')}
        aria-label={t('profiles.actions.trash')}
        onClick={() => onTrash(profile)}
      />
    </div>
  );
});
