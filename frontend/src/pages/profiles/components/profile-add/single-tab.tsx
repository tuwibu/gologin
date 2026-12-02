import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Form } from '@tuwibu/fluentkit-react';
import { FormInput, FormProvider, FormSwitch, FormTextarea, useForm } from '@/components/form';
import { useProfileMutations } from '../../hooks/use-profiles';
import { PROFILE_FORM_DEFAULTS, profileFormSchema, type ProfileFormValues } from '../../schemas';
import { GroupField, ProxyField, TagsField, VersionField } from '../profile-fields';

/** New single profile form. */
export function SingleTab({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const { create } = useProfileMutations();
  const schema = useMemo(() => profileFormSchema(t), [t]);
  const methods = useForm<ProfileFormValues>({ resolver: zodResolver(schema), defaultValues: PROFILE_FORM_DEFAULTS });

  const submit = methods.handleSubmit(async (v) => {
    try {
      await create.mutateAsync({ ...v, name: v.name.trim() });
      onDone();
    } catch {
      // The mutation already toasted the error; keep the form open for another attempt.
    }
  });

  return (
    <FormProvider {...methods}>
      <Form columns={2} as="div">
        <FormInput name="name" label={t('profiles.field.name')} required autoFocus placeholder={t('profiles.field.namePlaceholder')} />
        <GroupField />
        <TagsField />
        <VersionField />
        <FormTextarea name="note" label={t('profiles.field.note')} rows={2} span="full" />
        <ProxyField span="full" />
        <FormSwitch name="enableWebrtc" label={t('profiles.field.webrtc')} />
      </Form>
      <div className="flex justify-end mt-4">
        <Button variant="primary" loading={create.isPending} onClick={() => void submit()}>
          {create.isPending ? t('profiles.creating') : t('profiles.create')}
        </Button>
      </div>
    </FormProvider>
  );
}
