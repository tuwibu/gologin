import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Menu } from 'lucide-react';
import { TitleBar, Button, Icon, Tooltip, Brand, WindowControls } from '@tuwibu/fluentkit-react';
import { useTheme } from '@/providers/theme';
import { usePreferences } from '@/hooks/use-settings';
import { isWails, Quit, WindowMinimise, WindowToggleMaximise } from '@/lib/wails-runtime';

// Wails drag region: the bar drags, interactive clusters opt out via `no-drag`.
const DRAG = { ['--wails-draggable' as string]: 'drag' } as CSSProperties;
const NO_DRAG = { ['--wails-draggable' as string]: 'no-drag' } as CSSProperties;

interface Props {
  /** Resolved, already-translated page title — computed by AppShell, which owns the router. */
  title?: string;
  /** Translated section the page belongs to; shown before the title as `Section / Page`. */
  section?: string;
  /** Mobile shows the hamburger for the off-canvas nav; desktop shows Back. */
  showNavButton?: boolean;
  onOpenNav?: () => void;
  onBack?: () => void;
  /** No history entry to pop — the back button renders disabled. */
  canGoBack?: boolean;
  /** Desktop rail collapse toggle, shown beside the brand. Omitted on mobile (the rail is a drawer). */
  onToggleRail?: () => void;
  railCollapsed?: boolean;
}

export function AppShellTitleBar({
  title,
  section,
  showNavButton,
  onOpenNav,
  onBack,
  canGoBack,
  onToggleRail,
  railCollapsed,
}: Props) {
  const { t } = useTranslation();
  const { mode } = useTheme();
  const { setTheme } = usePreferences();
  const railLabel = railCollapsed ? t('nav.expandNav') : t('nav.collapseNav');

  const left = <Brand mark="G" name={t('brand')} />;

  // Sits at the rail's edge (the left block is the rail's width), so it reads as the rail's own handle.
  const railToggle = onToggleRail && (
    <Button
      variant="ghost"
      size="sm"
      iconOnly
      aria-label={railLabel}
      aria-expanded={!railCollapsed}
      title={railLabel}
      onClick={onToggleRail}
      style={{ marginLeft: 'auto', ...NO_DRAG }}
      icon={<Icon name="chevron-left" size={15} style={{ transform: railCollapsed ? 'rotate(180deg)' : undefined }} />}
    />
  );

  const center = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, ...NO_DRAG }}>
      {showNavButton ? (
        <Button variant="ghost" size="sm" iconOnly aria-label={t('nav.openNavigation')} onClick={onOpenNav} icon={<Menu size={16} />} />
      ) : (
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={t('common.back')}
          onClick={onBack}
          disabled={!canGoBack}
          icon={<Icon name="chevron-left" size={15} />}
        />
      )}
      <nav
        aria-label={t('common.breadcrumb')}
        className="truncate"
        style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, fontSize: 13 }}
      >
        {section && (
          <>
            <span className="truncate" style={{ color: 'var(--fk-muted)' }}>{section}</span>
            <span aria-hidden style={{ color: 'var(--fk-dim)' }}>/</span>
          </>
        )}
        <span className="truncate" style={{ fontWeight: 600 }}>{title}</span>
      </nav>
    </div>
  );

  const right = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, paddingRight: 8, ...NO_DRAG }}>
      <Tooltip content={mode === 'dark' ? t('common.lightMode') : t('common.darkMode')}>
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={t('common.toggleTheme')}
          onClick={() => setTheme(mode === 'dark' ? 'light' : 'dark')}
          icon={<Icon name={mode === 'dark' ? 'sun' : 'moon'} size={16} />}
        />
      </Tooltip>
      {isWails() && (
        <WindowControls
          style={{ marginLeft: 4 }}
          onMinimise={() => WindowMinimise()}
          onMaximise={() => WindowToggleMaximise()}
          onClose={() => Quit()}
        />
      )}
    </div>
  );

  return <TitleBar style={DRAG} left={<>{left}{railToggle}</>} center={center} right={right} />;
}
