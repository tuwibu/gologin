import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ConfirmDialog, Popover } from '@tuwibu/fluentkit-react';
import { ARRANGE_OPTIONS } from './arrange-options';
import { useRunningActions } from './use-running-actions';

/** Running count with Arrange (layout menu) and Close all; hidden while nothing runs. */
export function RunningActionsBar() {
  const { t } = useTranslation();
  const { runningCount, busy, confirmOpen, setConfirmOpen, closeAll, requestCloseAll, arrange } = useRunningActions();
  const [menuOpen, setMenuOpen] = useState(false);

  if (runningCount === 0) return null;

  return (
    <>
      <span aria-live="polite" style={{ fontSize: 13, color: 'var(--fk-muted)' }}>
        {t('profiles.running.count', { count: runningCount })}
      </span>
      <Popover
        open={menuOpen}
        onOpenChange={setMenuOpen}
        side="bottom"
        align="end"
        trigger={
          <Button variant="default" disabled={busy}>
            {t('profiles.running.arrange.button')}
          </Button>
        }
      >
        <div className="flex flex-col gap-1" style={{ width: 260, padding: 4 }}>
          {ARRANGE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            return (
              <button
                key={opt.id}
                type="button"
                className="flex items-start gap-2 w-full text-left px-2 py-2 rounded"
                onClick={() => {
                  setMenuOpen(false);
                  void arrange(opt.request);
                }}
              >
                <Icon size={16} aria-hidden="true" style={{ marginTop: 2, flexShrink: 0 }} />
                <span className="flex flex-col">
                  <span style={{ fontSize: 13, fontWeight: 500 }}>{t(opt.labelKey)}</span>
                  <span style={{ fontSize: 12, color: 'var(--fk-muted)' }}>{t(opt.descriptionKey)}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Popover>
      <Button variant="default" icon="square" danger disabled={busy} onClick={requestCloseAll}>
        {t('profiles.running.closeAll')}
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('profiles.running.closeAllTitle')}
        description={t('profiles.running.closeAllBody', { count: runningCount })}
        confirmText={t('profiles.running.closeAll')}
        danger
        loading={busy}
        onConfirm={() => void closeAll()}
      />
    </>
  );
}
