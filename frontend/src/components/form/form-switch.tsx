import type { ReactNode } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { Field, Switch } from '@tuwibu/fluentkit-react';

interface FormSwitchProps {
  name: string;
  label?: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}

/** RHF-bound fk Switch (label inline; error/hint below). */
export function FormSwitch({ name, label, hint, disabled }: FormSwitchProps) {
  const { control } = useFormContext();
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <Field htmlFor={name} hint={hint} error={fieldState.error?.message}>
          <Switch id={name} checked={!!field.value} onCheckedChange={field.onChange} disabled={disabled} label={label} />
        </Field>
      )}
    />
  );
}
