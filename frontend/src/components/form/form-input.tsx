import type { ReactNode } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { Field, Input, type InputProps } from '@tuwibu/fluentkit-react';

interface FormInputProps extends Omit<InputProps, 'name' | 'value' | 'defaultValue'> {
  name: string;
  label?: ReactNode;
  required?: boolean;
  hint?: ReactNode;
  /** Grid span when rendered inside an fk `Form`. `'full'` = whole row. */
  span?: number | 'full';
}

/** RHF-bound fk Input. Reads control from context; renders label/error/hint via the shell. */
export function FormInput({ name, label, required, hint, span, ...inputProps }: FormInputProps) {
  const { control } = useFormContext();
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <Field htmlFor={name} label={label} required={required} hint={hint} span={span} error={fieldState.error?.message}>
          <Input id={name} block {...inputProps} value={(field.value as string | undefined) ?? ''} onChange={field.onChange} onBlur={field.onBlur} ref={field.ref} invalid={!!fieldState.error} />
        </Field>
      )}
    />
  );
}
