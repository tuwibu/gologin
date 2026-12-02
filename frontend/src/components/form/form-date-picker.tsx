import type { ReactNode } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { DatePicker, Field, type DatePickerProps } from '@tuwibu/fluentkit-react';

interface FormDatePickerProps extends Omit<DatePickerProps, 'value' | 'defaultValue' | 'onChange'> {
  name: string;
  label?: ReactNode;
  required?: boolean;
  hint?: ReactNode;
}

/** RHF-bound fk DatePicker. Form state holds a `Date | null`; convert to ISO at the
 * service boundary (matches the existing app convention). */
export function FormDatePicker({ name, label, required, hint, ...props }: FormDatePickerProps) {
  const { control } = useFormContext();
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <Field htmlFor={name} label={label} required={required} hint={hint} error={fieldState.error?.message}>
          <DatePicker {...props} value={(field.value as Date | null | undefined) ?? null} onChange={field.onChange} />
        </Field>
      )}
    />
  );
}
