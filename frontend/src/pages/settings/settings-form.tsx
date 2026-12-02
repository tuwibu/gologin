import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import type { TFunction } from 'i18next';
import { Button, Form, toast, type Option } from '@tuwibu/fluentkit-react';
import { FormInput, FormProvider, FormSelect, useForm } from '@/components/form';
import { errorMessage } from '@/lib/api';
import { useSaveSettings } from '@/hooks/use-settings';
import type { Settings } from '../../../bindings/gologin/models.js';

// Limits mirror validateSettings in bindings_settings.go.
const RAM_MIN = 50;
const RAM_MAX = 99;
const BULK_MIN = 1;
const BULK_MAX = 10;

function settingsSchema(t: TFunction) {
  return z.object({
    language: z.enum(['vi', 'en']),
    theme: z.enum(['dark', 'light', 'system']),
    ramGatePercent: z.coerce
      .number({ invalid_type_error: t('settings.validation.ramRange', { min: RAM_MIN, max: RAM_MAX }) })
      .int(t('settings.validation.ramRange', { min: RAM_MIN, max: RAM_MAX }))
      .min(RAM_MIN, t('settings.validation.ramRange', { min: RAM_MIN, max: RAM_MAX }))
      .max(RAM_MAX, t('settings.validation.ramRange', { min: RAM_MIN, max: RAM_MAX })),
    maxBulkConcurrency: z.coerce
      .number({ invalid_type_error: t('settings.validation.bulkRange', { min: BULK_MIN, max: BULK_MAX }) })
      .int(t('settings.validation.bulkRange', { min: BULK_MIN, max: BULK_MAX }))
      .min(BULK_MIN, t('settings.validation.bulkRange', { min: BULK_MIN, max: BULK_MAX }))
      .max(BULK_MAX, t('settings.validation.bulkRange', { min: BULK_MIN, max: BULK_MAX })),
  });
}
type SettingsFormValues = z.infer<ReturnType<typeof settingsSchema>>;

const LANGUAGE_OPTIONS: Option[] = [
  { value: 'vi', label: 'Tiếng Việt' },
  { value: 'en', label: 'English' },
];

/** Editable app settings. Language and theme apply as soon as the saved settings reach the providers. */
export function SettingsForm({ settings }: { settings: Settings }) {
  const { t } = useTranslation();
  const save = useSaveSettings();
  const schema = useMemo(() => settingsSchema(t), [t]);
  const methods = useForm<SettingsFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      language: settings.language === 'en' ? 'en' : 'vi',
      theme: settings.theme === 'light' || settings.theme === 'system' ? settings.theme : 'dark',
      ramGatePercent: settings.ramGatePercent,
      maxBulkConcurrency: settings.maxBulkConcurrency,
    },
  });

  const themeOptions = useMemo<Option[]>(
    () => [
      { value: 'dark', label: t('settings.theme.dark') },
      { value: 'light', label: t('settings.theme.light') },
      { value: 'system', label: t('settings.theme.system') },
    ],
    [t],
  );

  const submit = methods.handleSubmit(async (v) => {
    try {
      await save.mutateAsync(v);
      methods.reset(v);
      toast.success(t('settings.saved'));
    } catch (err) {
      toast.error(errorMessage(err, t('settings.saveFailed')));
    }
  });

  return (
    <FormProvider {...methods}>
      <Form columns={2} as="div">
        <FormSelect name="language" label={t('settings.language')} options={LANGUAGE_OPTIONS} />
        <FormSelect name="theme" label={t('settings.themeLabel')} options={themeOptions} />
        <FormInput
          name="ramGatePercent"
          type="number"
          min={RAM_MIN}
          max={RAM_MAX}
          label={t('settings.ramGate')}
          hint={t('settings.ramGateHint', { min: RAM_MIN, max: RAM_MAX })}
        />
        <FormInput
          name="maxBulkConcurrency"
          type="number"
          min={BULK_MIN}
          max={BULK_MAX}
          label={t('settings.maxBulk')}
          hint={t('settings.maxBulkHint', { min: BULK_MIN, max: BULK_MAX })}
        />
      </Form>
      <div className="flex justify-end mt-4">
        <Button variant="primary" loading={save.isPending} disabled={!methods.formState.isDirty} onClick={() => void submit()}>
          {t('common.save')}
        </Button>
      </div>
    </FormProvider>
  );
}
