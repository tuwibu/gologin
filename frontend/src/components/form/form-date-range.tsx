import type { ReactNode } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { DateRangePicker, Field, type DateRangePickerProps, type DateRange } from '@tuwibu/fluentkit-react';

interface FormDateRangeProps extends Omit<DateRangePickerProps, 'value' | 'defaultValue' | 'onChange'> {
  name: string;
  label?: ReactNode;
  required?: boolean;
  hint?: ReactNode;
}

/** RHF-bound fk DateRangePicker. Form state holds a `DateRange | null`. */
export function FormDateRange({ name, label, required, hint, ...props }: FormDateRangeProps) {
  const { control } = useFormContext();
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <Field htmlFor={name} label={label} required={required} hint={hint} error={fieldState.error?.message}>
          <DateRangePicker {...props} value={(field.value as DateRange | null | undefined) ?? null} onChange={field.onChange} />
        </Field>
      )}
    />
  );
}
