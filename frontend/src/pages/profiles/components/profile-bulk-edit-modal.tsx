import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { zodResolver } from '@hookform/resolvers/zod';
import { Form, Modal, ModalActions } from '@tuwibu/fluentkit-react';
import { FormProvider, useForm } from '@/components/form';
import { bulkPatchInput, useProfileMutations } from '../hooks/use-profiles';
import { profileFormSchema } from '../schemas';
import { GroupField, ProxyField, TagsField } from './profile-fields';

export type BulkEditKind = 'group' | 'tags' | 'proxy';

export interface BulkEditTarget {
  kind: BulkEditKind;
  ids: number[];
}

interface FormValues {
  groupId: number;
  tags: string[];
  proxyId: number;
  proxyStr: string;
}

function BulkEditForm({ target, onClose }: { target: BulkEditTarget; onClose: (done: boolean) => void }) {
  const { t } = useTranslation();
  const { updateBulk } = useProfileMutations();
  const schema = useMemo(() => profileFormSchema(t).pick({ groupId: true, tags: true, proxyId: true, proxyStr: true }), [t]);
  const methods = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { groupId: 0, tags: [], proxyId: 0, proxyStr: '' },
  });

  const submit = methods.handleSubmit(async (v) => {
    const patch =
      target.kind === 'group'
        ? bulkPatchInput({ groupId: v.groupId })
        : target.kind === 'tags'
          ? bulkPatchInput({ tags: v.tags })
          : bulkPatchInput({ proxyId: v.proxyId, proxyStr: v.proxyId !== 0 ? null : v.proxyStr.trim() });
    try {
      await updateBulk.mutateAsync({ ids: target.ids, patch });
      onClose(true);
    } catch {
      // The mutation already toasted the error; keep the dialog open.
    }
  });

  return (
    <>
      <FormProvider {...methods}>
        <Form as="div">
          {target.kind === 'group' && <GroupField />}
          {target.kind === 'tags' && <TagsField />}
          {target.kind === 'proxy' && <ProxyField />}
        </Form>
      </FormProvider>
      <div className="mt-4">
        <ModalActions
          cancel={{ label: t('common.cancel'), onClick: () => onClose(false), disabled: updateBulk.isPending }}
          submit={{ label: t('common.apply'), onClick: () => void submit(), loading: updateBulk.isPending }}
        />
      </div>
    </>
  );
}

interface ProfileBulkEditModalProps {
  /** null closes the modal. `onClose(true)` = patch applied (caller clears the selection). */
  target: BulkEditTarget | null;
  onClose: (applied: boolean) => void;
}

/** Change group, replace tags or assign a proxy on every selected profile. */
export function ProfileBulkEditModal({ target, onClose }: ProfileBulkEditModalProps) {
  const { t } = useTranslation();
  const title = target
    ? t(`profiles.bulkEdit.${target.kind}`, { count: target.ids.length })
    : '';
  return (
    <Modal open={target != null} onOpenChange={(o) => !o && onClose(false)} size="md" title={title}>
      {target && <BulkEditForm target={target} onClose={onClose} />}
    </Modal>
  );
}
