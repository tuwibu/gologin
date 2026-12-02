import { useState, type ReactNode } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { Field, Input, Icon, toast, type InputProps } from '@tuwibu/fluentkit-react';
import { useTranslation } from 'react-i18next';

interface FormSecretInputProps extends Omit<InputProps, 'name' | 'value' | 'defaultValue' | 'type' | 'suffix'> {
  name: string;
  label?: ReactNode;
  required?: boolean;
  hint?: ReactNode;
  /** Show the copy-to-clipboard affordance. Default true. */
  copyable?: boolean;
  /** Grid span when rendered inside an fk `Form`. `'full'` = whole row. */
  span?: number | 'full';
}

const iconBtn = { display: 'inline-flex', alignItems: 'center', cursor: 'pointer', color: 'var(--fk-muted)' } as const;

/** RHF-bound secret field: masked fk Input with reveal (eye) + copy affordances.
 * Ports the reveal/copy behaviour from the old ui/secret-field. */
export function FormSecretInput({ name, label, required, hint, copyable = true, span, ...props }: FormSecretInputProps) {
  const { control } = useFormContext();
  const { t } = useTranslation();
  const [revealed, setRevealed] = useState(false);

  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const value = (field.value as string | undefined) ?? '';
        const copy = async () => {
          try {
            await navigator.clipboard.writeText(value);
            toast.success(t('copied'));
          } catch {
            toast.error(t('copyFailed'));
          }
        };
        return (
          <Field htmlFor={name} label={label} required={required} hint={hint} span={span} error={fieldState.error?.message}>
            <Input
              id={name}
              block
              {...props}
              type={revealed ? 'text' : 'password'}
              value={value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              ref={field.ref}
              invalid={!!fieldState.error}
              suffix={
                <span style={{ display: 'inline-flex', gap: 6 }}>
                  <span role="button" tabIndex={0} aria-label={revealed ? 'Hide' : 'Reveal'} style={iconBtn} onClick={() => setRevealed((r) => !r)}>
                    <Icon name={revealed ? 'eye-off' : 'eye'} size={15} />
                  </span>
                  {copyable && (
                    <span role="button" tabIndex={0} aria-label="Copy" style={iconBtn} onClick={copy}>
                      <Icon name="copy" size={15} />
                    </span>
                  )}
                </span>
              }
            />
          </Field>
        );
      }}
    />
  );
}
