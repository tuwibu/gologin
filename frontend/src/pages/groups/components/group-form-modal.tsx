import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import type { TFunction } from 'i18next';
import { ColorSwatchPicker, Field, Form, Modal, ModalActions } from '@tuwibu/fluentkit-react';
import { Controller, FormInput, FormProvider, FormTextarea, useForm } from '@/components/form';
import { useGroupMutations, type Group } from '../hooks/use-groups';

// Limits mirror the Go-side validation (name via validName, note via validNote, colour <= 20 chars).
const MAX_NAME_LEN = 100;
const MAX_NOTE_LEN = 2000;

function groupFormSchema(t: TFunction) {
  return z.object({
    name: z
      .string()
      .trim()
      .min(1, t('groups.validation.nameRequired'))
      .max(MAX_NAME_LEN, t('groups.validation.nameTooLong', { max: MAX_NAME_LEN })),
    color: z.string(),
    note: z.string().max(MAX_NOTE_LEN, t('groups.validation.noteTooLong', { max: MAX_NOTE_LEN })),
  });
}
type GroupFormValues = z.infer<ReturnType<typeof groupFormSchema>>;

function GroupForm({ group, onClose }: { group: Group | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { create, update } = useGroupMutations();
  const schema = useMemo(() => groupFormSchema(t), [t]);
  const methods = useForm<GroupFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: group?.name ?? '', color: group?.color ?? '', note: group?.note ?? '' },
  });
  const pending = create.isPending || update.isPending;

  const submit = methods.handleSubmit(async (v) => {
    const input = { ...v, name: v.name.trim() };
    try {
      if (group) await update.mutateAsync({ id: group.id, input });
      else await create.mutateAsync(input);
      onClose();
    } catch {
      // The mutation already toasted the error; keep the dialog open.
    }
  });

  return (
    <>
      <FormProvider {...methods}>
        <Form as="div">
          <FormInput name="name" label={t('groups.field.name')} required autoFocus />
          <Controller
            name="color"
            control={methods.control}
            render={({ field }) => (
              <Field htmlFor="color" label={t('groups.field.color')}>
                <ColorSwatchPicker value={field.value || undefined} onChange={(c) => field.onChange(c ?? '')} />
              </Field>
            )}
          />
          <FormTextarea name="note" label={t('groups.field.note')} rows={3} />
        </Form>
      </FormProvider>
      <div className="mt-4">
        <ModalActions
          cancel={{ label: t('common.cancel'), onClick: onClose, disabled: pending }}
          submit={{ label: group ? t('common.save') : t('groups.new.create'), onClick: () => void submit(), loading: pending }}
        />
      </div>
    </>
  );
}

export interface GroupFormTarget {
  /** null = create a new group. */
  group: Group | null;
}

interface GroupFormModalProps {
  /** null closes the modal. */
  target: GroupFormTarget | null;
  onClose: () => void;
}

/** Create or edit a group (name, colour, note). */
export function GroupFormModal({ target, onClose }: GroupFormModalProps) {
  const { t } = useTranslation();
  return (
    <Modal
      open={target != null}
      onOpenChange={(o) => !o && onClose()}
      size="md"
      title={target?.group ? t('groups.edit.title') : t('groups.new.title')}
    >
      {target && <GroupForm key={target.group?.id ?? 'new'} group={target.group} onClose={onClose} />}
    </Modal>
  );
}
