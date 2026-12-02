import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Form, Progress } from '@tuwibu/fluentkit-react';
import { FormInput, FormProvider, FormTextarea, useForm } from '@/components/form';
import { errorMessage } from '@/lib/api';
import { useBulkProgress, useProfileMutations } from '../../hooks/use-profiles';
import { BULK_FORM_DEFAULTS, bulkFormSchema, splitLines, type BulkFormValues } from '../../schemas';
import { GroupField, TagsField, VersionField } from '../profile-fields';
import { BulkResultPanel, type BulkFailureRow } from './bulk-result-panel';

interface Result {
  created: number;
  failed: BulkFailureRow[];
}

/** Create many profiles at once: name = prefix + running index; proxies from the list round-robin. */
export function BulkTab({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const { createBulk } = useProfileMutations();
  const progress = useBulkProgress(createBulk.isPending);
  const schema = useMemo(() => bulkFormSchema(t), [t]);
  const methods = useForm<BulkFormValues>({ resolver: zodResolver(schema), defaultValues: BULK_FORM_DEFAULTS });
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = methods.handleSubmit(async (v) => {
    setError(null);
    const namePrefix = v.namePrefix;
    try {
      const res = await createBulk.mutateAsync({
        count: v.count,
        namePrefix,
        startIndex: v.startIndex,
        groupId: v.groupId,
        tags: v.tags,
        proxies: splitLines(v.proxiesText),
        browserVersion: v.browserVersion,
      });
      setResult({
        created: res.created,
        failed: (res.failed ?? []).map((f) => ({ label: `${namePrefix}${v.startIndex + f.index}`, error: f.error })),
      });
    } catch (err) {
      setError(errorMessage(err, t('profiles.toast.createFailed')));
    }
  });

  if (result) {
    return (
      <BulkResultPanel
        created={result.created}
        failed={result.failed}
        onAgain={() => setResult(null)}
        onClose={onDone}
      />
    );
  }

  const pct = progress && progress.total > 0 ? (progress.done / progress.total) * 100 : 0;

  return (
    <FormProvider {...methods}>
      <Form columns={2} as="div">
        <FormInput name="count" type="number" min={1} label={t('profiles.bulk.count')} required />
        <FormInput name="startIndex" type="number" min={0} label={t('profiles.bulk.startIndex')} />
        <FormInput name="namePrefix" label={t('profiles.bulk.prefix')} required hint={t('profiles.bulk.prefixHint')} span="full" />
        <GroupField />
        <VersionField />
        <TagsField span="full" />
        <FormTextarea
          name="proxiesText"
          rows={4}
          label={t('profiles.bulk.proxies')}
          hint={t('profiles.bulk.proxiesHint')}
          placeholder={'host:port\nuser:pass@host:port\nsocks5://host:port:user:pass'}
          span="full"
        />
      </Form>
      {error && (
        <div className="mt-3">
          <Alert tone="destructive">{error}</Alert>
        </div>
      )}
      {createBulk.isPending && (
        <div className="mt-3 flex flex-col gap-1" aria-live="polite">
          <Progress value={pct} showLabel />
          {progress && (
            <span style={{ fontSize: 12, color: 'var(--fk-muted)' }}>
              {t('profiles.bulk.progress', { done: progress.done, total: progress.total })}
            </span>
          )}
        </div>
      )}
      <div className="flex justify-end mt-4">
        <Button variant="primary" loading={createBulk.isPending} onClick={() => void submit()}>
          {createBulk.isPending ? t('profiles.creating') : t('profiles.create')}
        </Button>
      </div>
    </FormProvider>
  );
}
