import { forwardRef, useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Icon, Popover, Select, Tooltip, type Option } from '@tuwibu/fluentkit-react';
import { useTheme } from '@/providers/theme';
import { usePreferences, type Language, type ThemeMode } from '@/hooks/use-settings';

// Rail-footer preferences menu. No auth in this app: only theme and language.

const MODE_OPTS: Option[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
];
const LANG_OPTS: Option[] = [
  { value: 'vi', label: 'Tiếng Việt' },
  { value: 'en', label: 'English' },
];

const rowStyle = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '4px 0 4px 10px' } as const;

/* The popover trigger merges its props and ref into its child, so the tooltip has to sit inside a
 * component that forwards both down to the real button. */
const FootButton = forwardRef<HTMLButtonElement, ComponentProps<typeof Button> & { tooltip?: string }>(
  function FootButton({ tooltip, ...props }, ref) {
    const button = <Button ref={ref} {...props} />;
    return tooltip ? <Tooltip content={tooltip} side="right">{button}</Tooltip> : button;
  },
);

interface Props {
  /** Icon-only rail: no room for the label, so only the icon stays (label in a tooltip). */
  collapsed?: boolean;
}

export function RailUserFoot({ collapsed }: Props) {
  const { t, i18n } = useTranslation();
  const { mode } = useTheme();
  const { setLanguage, setTheme } = usePreferences();
  const [open, setOpen] = useState(false);
  const label = t('common.preferences');
  const icon = <Icon name="languages" size={16} />;

  const trigger = collapsed ? (
    <FootButton variant="ghost" iconOnly tooltip={label} aria-label={label} icon={icon} />
  ) : (
    <FootButton
      variant="ghost"
      block
      align="start"
      icon={icon}
      iconRight={<Icon name="chevron-up" size={14} style={{ color: 'var(--fk-muted)' }} />}
    >
      <span className="truncate" style={{ flex: 1, textAlign: 'left' }}>{label}</span>
    </FootButton>
  );

  return (
    <div
      style={{
        display: 'flex',
        justifyContent: collapsed ? 'center' : undefined,
        padding: '8px 0 2px',
        borderTop: '1px solid var(--fk-divider)',
      }}
    >
      <Popover
        trigger={trigger}
        open={open}
        onOpenChange={setOpen}
        side="top"
        align="start"
        onInteractOutside={(e) => {
          // Keep the menu open when interacting with a nested fk overlay (Select flyouts portal
          // outside this popover, so Radix reads them as an outside interaction).
          if ((e.target as HTMLElement)?.closest?.('[data-fk-overlay]')) e.preventDefault();
        }}
      >
        <div style={{ width: 236, display: 'flex', flexDirection: 'column', gap: 4, padding: 4 }}>
          <label style={rowStyle}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}><Icon name="moon" size={15} />{t('common.theme')}</span>
            <Select size="sm" options={MODE_OPTS} value={mode} onChange={(v) => setTheme(v as ThemeMode)} style={{ width: 104 }} aria-label={t('common.theme')} />
          </label>
          <label style={rowStyle}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}><Icon name="languages" size={15} />{t('common.language')}</span>
            <Select size="sm" options={LANG_OPTS} value={i18n.language} onChange={(v) => setLanguage(v as Language)} style={{ width: 104 }} aria-label={t('common.language')} />
          </label>
        </div>
      </Popover>
    </div>
  );
}
