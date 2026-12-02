import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { zodResolver } from '@hookform/resolvers/zod';
import { Form, Modal, ModalActions } from '@tuwibu/fluentkit-react';
import { FormInput, FormProvider, FormSwitch, FormTextarea, useForm } from '@/components/form';
import { updateInput, useProfileMutations, type Profile } from '../hooks/use-profiles';
import { profileFormSchema, type ProfileFormValues } from '../schemas';
import { GroupField, ProxyField, TagsField, VersionField } from './profile-fields';

function toFormValues(p: Profile): ProfileFormValues {
  return {
    name: p.name,
    groupId: p.groupId ?? 0,
    tags: p.tags ?? [],
    note: p.note ?? '',
    proxyId: p.proxyId ?? 0,
    proxyStr: p.proxyStr ?? '',
    browserVersion: p.browserVersion ?? '',
    enableWebrtc: p.enableWebrtc,
  };
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

function EditForm({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const { t } = useTranslation();
  const { update } = useProfileMutations();
  const initial = useMemo(() => toFormValues(profile), [profile]);
  const schema = useMemo(() => profileFormSchema(t), [t]);
  const methods = useForm<ProfileFormValues>({ resolver: zodResolver(schema), defaultValues: initial });

  const submit = methods.handleSubmit(async (v) => {
    // Send only what changed: Go leaves null fields untouched.
    const patch = updateInput({});
    if (v.name.trim() !== initial.name) patch.name = v.name.trim();
    if (v.groupId !== initial.groupId) patch.groupId = v.groupId;
    if (!sameList(v.tags, initial.tags)) patch.tags = v.tags;
    if (v.note !== initial.note) patch.note = v.note;
    if (v.browserVersion !== initial.browserVersion) patch.browserVersion = v.browserVersion;
    if (v.enableWebrtc !== initial.enableWebrtc) patch.enableWebrtc = v.enableWebrtc;
    if (v.proxyId !== initial.proxyId || v.proxyStr.trim() !== initial.proxyStr) {
      // A saved proxy wins and clears the string; otherwise the string (or nothing) replaces the link.
      patch.proxyId = v.proxyId;
      patch.proxyStr = v.proxyId !== 0 ? null : v.proxyStr.trim();
    }
    try {
      await update.mutateAsync({ id: profile.id, patch });
      onClose();
    } catch {
      // The mutation already toasted the error; keep the dialog open.
    }
  });

  return (
    <>
      <FormProvider {...methods}>
        <Form columns={2} as="div">
          <FormInput name="name" label={t('profiles.field.name')} required autoFocus span="full" />
          <GroupField />
          <VersionField />
          <TagsField span="full" />
          <FormTextarea name="note" label={t('profiles.field.note')} rows={3} span="full" />
          <ProxyField span="full" />
          <FormSwitch name="enableWebrtc" label={t('profiles.field.webrtc')} hint={t('profiles.field.webrtcHint')} />
        </Form>
      </FormProvider>
      <div className="mt-4">
        <ModalActions
          cancel={{ label: t('common.cancel'), onClick: onClose, disabled: update.isPending }}
          submit={{ label: t('common.save'), onClick: () => void submit(), loading: update.isPending }}
        />
      </div>
    </>
  );
}

interface ProfileEditDialogProps {
  /** Profile being edited; null closes the dialog. */
  profile: Profile | null;
  onClose: () => void;
}

export function ProfileEditDialog({ profile, onClose }: ProfileEditDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal open={profile != null} onOpenChange={(o) => !o && onClose()} size="lg" title={t('profiles.edit.title')}>
      {profile && <EditForm key={profile.id} profile={profile} onClose={onClose} />}
    </Modal>
  );
}
