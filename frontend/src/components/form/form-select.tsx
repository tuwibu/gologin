import type { ReactNode } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { Field, Select, type SingleSelectProps, type SelectValue } from '@tuwibu/fluentkit-react';

type SharedSelectProps = Omit<SingleSelectProps, 'mode' | 'value' | 'onChange' | 'defaultValue'>;

interface FormSelectProps extends SharedSelectProps {
  name: string;
  label?: ReactNode;
  required?: boolean;
  hint?: ReactNode;
  /** `'multiple'` binds an array value; omit for single. */
  mode?: 'multiple';
}

/** RHF-bound fk Select. Single value or (mode="multiple") an array. */
export function FormSelect({ name, label, required, hint, mode, ...props }: FormSelectProps) {
  const { control } = useFormContext();
  // Field's `htmlFor` cannot name the control: Select renders a React Aria combobox whose
  // generated id never matches `name`, and React Aria reads only its own label props — it
  // does not look for an external <label for>. Mirror the visible label onto the combobox
  // so it has an accessible name. Non-string labels fall through to the call-site's own
  // `aria-label`, which now reaches the control.
  const ariaLabel = props['aria-label'] ?? (typeof label === 'string' ? label : undefined);
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <Field htmlFor={name} label={label} required={required} hint={hint} error={fieldState.error?.message}>
          {mode === 'multiple' ? (
            <Select block {...props} aria-label={ariaLabel} mode="multiple" value={(field.value as SelectValue[] | undefined) ?? []} onChange={field.onChange} />
          ) : (
            <Select block {...props} aria-label={ariaLabel} value={(field.value as SelectValue | undefined) ?? null} onChange={field.onChange} />
          )}
        </Field>
      )}
    />
  );
}
