import { type ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface FormFieldGroupProps {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  /** Right-aligned slot for actions (Switch, button, chip). */
  headerRight?: ReactNode;
  /** When true, content area fades + blocks pointer events. Header stays interactive. */
  disabled?: boolean;
  children: ReactNode;
  className?: string;
}

/**
 * Bordered container for grouped form sections.
 * Header row supports icon + title + description + right-aligned action slot
 * (e.g. master Switch). Disabled state fades the content area only — header
 * stays interactive so the master toggle remains clickable.
 */
export function FormFieldGroup({
  title,
  description,
  icon,
  headerRight,
  disabled,
  children,
  className,
}: FormFieldGroupProps) {
  return (
    <div
      data-slot="form-field-group"
      data-disabled={disabled || undefined}
      className={cn(
        'rounded-lg border border-[var(--fk-card-border)] bg-[var(--fk-card)] p-4',
        className,
      )}
    >
      <div className="flex items-center gap-3 mb-3.5 pb-2 border-b border-[var(--fk-divider)]">
        {icon && (
          <div className="shrink-0 text-muted-foreground">{icon}</div>
        )}
        <div className="flex-1 min-w-0">
          <div className="text-body font-semibold text-foreground leading-tight">
            {title}
          </div>
          {description && (
            <div className="text-caption text-muted-foreground mt-0.5">{description}</div>
          )}
        </div>
        {headerRight && (
          <div className="shrink-0 flex items-center">{headerRight}</div>
        )}
      </div>
      <div
        className={cn(
          'transition-opacity duration-200',
          disabled && 'opacity-40 pointer-events-none select-none',
        )}
      >
        {children}
      </div>
    </div>
  );
}
