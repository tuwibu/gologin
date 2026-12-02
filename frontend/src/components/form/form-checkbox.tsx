import type { ReactNode } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { Checkbox, Field } from '@tuwibu/fluentkit-react';

interface FormCheckboxProps {
  name: string;
  label?: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}

/** RHF-bound fk Checkbox (label sits inline; error/hint render below). */
export function FormCheckbox({ name, label, hint, disabled }: FormCheckboxProps) {
  const { control } = useFormContext();
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <Field htmlFor={name} hint={hint} error={fieldState.error?.message}>
          <Checkbox id={name} checked={!!field.value} onCheckedChange={field.onChange} disabled={disabled} label={label} />
        </Field>
      )}
    />
  );
}
