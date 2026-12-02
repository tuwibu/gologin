import type { ReactNode } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { Field, Textarea, type TextareaProps } from '@tuwibu/fluentkit-react';

interface FormTextareaProps extends Omit<TextareaProps, 'name' | 'value' | 'defaultValue'> {
  name: string;
  label?: ReactNode;
  required?: boolean;
  hint?: ReactNode;
  /** Grid span when rendered inside an fk `Form`. `'full'` = whole row. */
  span?: number | 'full';
}

/** RHF-bound fk Textarea. */
export function FormTextarea({ name, label, required, hint, span, ...props }: FormTextareaProps) {
  const { control } = useFormContext();
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <Field htmlFor={name} label={label} required={required} hint={hint} span={span} error={fieldState.error?.message}>
          <Textarea id={name} {...props} value={(field.value as string | undefined) ?? ''} onChange={field.onChange} onBlur={field.onBlur} ref={field.ref} invalid={!!fieldState.error} />
        </Field>
      )}
    />
  );
}
