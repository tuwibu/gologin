import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Field, Input, Select, type Option } from '@tuwibu/fluentkit-react';
import { Controller, useFormContext } from '@/components/form';
import { GroupSelect } from '@/components/filters/group-select';
import { CountryFlag } from '@/components/country-flag';
import { api, errorMessage } from '@/lib/api';
import type { ProxyCheckResult } from '../../../../bindings/gologin/models.js';
import { useBrowserVersions, useProfileTags, useProxies } from '../hooks/use-profiles';
import { isValidProxyString } from '../schemas';

/** Select option value standing for "latest" (browserVersion ''): React Aria dislikes empty-string keys. */
const LATEST = '__latest__';

// Form fields shared by the single-create, bulk-create and edit forms. They read/write the form
// context by name: groupId, tags, browserVersion, proxyId + proxyStr.

/** Version options: "latest" ('' = resolved at launch) first, then each version marked when installed. */
export function useVersionOptions(): { options: Option[]; isLoading: boolean } {
  const { t } = useTranslation();
  const { data, isLoading } = useBrowserVersions();
  const options = useMemo<Option[]>(
    () => [
      { value: LATEST, label: t('profiles.version.latest') },
      ...(data ?? []).map((v) => ({
        value: v.version,
        label: v.version,
        badge: v.installed ? t('profiles.version.installed') : undefined,
      })),
    ],
    [data, t],
  );
  return { options, isLoading };
}

export function VersionField({ span }: { span?: number | 'full' }) {
  const { t } = useTranslation();
  const { control } = useFormContext();
  const { options, isLoading } = useVersionOptions();
  return (
    <Controller
      name="browserVersion"
      control={control}
      render={({ field }) => (
        <Field htmlFor="browserVersion" label={t('profiles.field.version')} span={span}>
          <Select
            block
            showSearch
            loading={isLoading}
            aria-label={t('profiles.field.version')}
            options={options}
            value={(field.value as string | undefined) || LATEST}
            onChange={(v) => field.onChange(v == null || v === LATEST ? '' : String(v))}
          />
        </Field>
      )}
    />
  );
}

export function GroupField({ span }: { span?: number | 'full' }) {
  const { t } = useTranslation();
  const { control } = useFormContext();
  return (
    <Controller
      name="groupId"
      control={control}
      render={({ field }) => (
        <Field htmlFor="groupId" label={t('profiles.field.group')} span={span}>
          <GroupSelect
            variant="form"
            placeholder={t('profiles.field.noGroup')}
            value={field.value || null}
            onChange={(id) => field.onChange(id ?? 0)}
          />
        </Field>
      )}
    />
  );
}

/** Free-text tag chips with the existing tags as suggestions. */
export function TagsField({ span }: { span?: number | 'full' }) {
  const { t } = useTranslation();
  const { control } = useFormContext();
  const { data } = useProfileTags();
  const options = useMemo<Option[]>(() => (data ?? []).map((tag) => ({ value: tag, label: tag })), [data]);
  return (
    <Controller
      name="tags"
      control={control}
      render={({ field, fieldState }) => (
        <Field htmlFor="tags" label={t('profiles.field.tags')} span={span} error={fieldState.error?.message}>
          <Select
            block
            mode="tags"
            aria-label={t('profiles.field.tags')}
            placeholder={t('profiles.field.tagsPlaceholder')}
            options={options}
            value={(field.value as string[] | undefined) ?? []}
            onChange={(v) => field.onChange(v.map(String))}
          />
        </Field>
      )}
    />
  );
}

/** Picks a saved proxy or a typed proxy string (mutually exclusive) and can test the typed one. */
export function ProxyField({ span }: { span?: number | 'full' }) {
  const { t } = useTranslation();
  const { control, setValue, watch, formState } = useFormContext();
  const { data: proxies, isLoading } = useProxies();
  const [check, setCheck] = useState<{ pending: boolean; result?: ProxyCheckResult; error?: string }>({ pending: false });

  const proxyId = (watch('proxyId') as number) || 0;
  const proxyStr = (watch('proxyStr') as string) ?? '';
  const strError = (formState.errors.proxyStr?.message as string | undefined) ?? undefined;

  const options = useMemo<Option[]>(
    () =>
      (proxies ?? []).map((p) => ({
        value: p.id,
        label: `${p.scheme}://${p.address}`,
        description: p.name || undefined,
        icon: <CountryFlag code={p.country} size={12} />,
      })),
    [proxies],
  );

  const runCheck = async () => {
    setCheck({ pending: true });
    try {
      setCheck({ pending: false, result: await api.CheckProxyDirect(proxyStr.trim()) });
    } catch (err) {
      setCheck({ pending: false, error: errorMessage(err, t('profiles.proxy.checkFailed')) });
    }
  };

  const canCheck = proxyStr.trim() !== '' && isValidProxyString(proxyStr);

  return (
    <Field label={t('profiles.field.proxy')} span={span} error={strError}>
      <div className="flex flex-col gap-2">
        <Select
          block
          showSearch
          allowClear
          loading={isLoading}
          aria-label={t('profiles.proxy.saved')}
          placeholder={t('profiles.proxy.savedPlaceholder')}
          options={options}
          value={proxyId || null}
          onChange={(v) => {
            setValue('proxyId', v == null ? 0 : Number(v), { shouldDirty: true });
            if (v != null) setValue('proxyStr', '', { shouldDirty: true, shouldValidate: true });
            setCheck({ pending: false });
          }}
        />
        <div className="flex gap-2 items-start">
          <div className="flex-1 min-w-0">
            <Controller
              name="proxyStr"
              control={control}
              render={({ field }) => (
                <Input
                  block
                  id="proxyStr"
                  disabled={proxyId !== 0}
                  placeholder={t('profiles.proxy.stringPlaceholder')}
                  aria-label={t('profiles.proxy.string')}
                  value={(field.value as string | undefined) ?? ''}
                  invalid={!!strError}
                  onBlur={field.onBlur}
                  onChange={(e) => {
                    field.onChange(e.target.value);
                    setCheck({ pending: false });
                  }}
                />
              )}
            />
          </div>
          <Button type="button" variant="outline" loading={check.pending} disabled={!canCheck || proxyId !== 0} onClick={() => void runCheck()}>
            {t('profiles.proxy.check')}
          </Button>
        </div>
        {check.error && <Alert tone="destructive">{check.error}</Alert>}
        {check.result && (
          <Alert tone={check.result.isAlive ? 'success' : 'destructive'}>
            {check.result.isAlive
              ? t('profiles.proxy.alive', { ip: check.result.ip, country: check.result.country, ms: check.result.latencyMs })
              : t('profiles.proxy.dead', { error: check.result.error })}
          </Alert>
        )}
      </div>
    </Field>
  );
}
