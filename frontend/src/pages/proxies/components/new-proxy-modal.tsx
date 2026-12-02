import { useTranslation } from 'react-i18next';
import { Modal, Tabs } from '@tuwibu/fluentkit-react';
import { SingleTab } from './proxy-add/single-tab';
import { BulkTab } from './proxy-add/bulk-tab';

interface NewProxyModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Add proxies: one at a time or imported from pasted text. */
export function NewProxyModal({ open, onOpenChange }: NewProxyModalProps) {
  const { t } = useTranslation();
  const close = () => onOpenChange(false);
  return (
    <Modal open={open} onOpenChange={onOpenChange} size="lg" title={t('proxies.new.title')}>
      {/* Mounted only while open, so each reopen starts from a clean form. */}
      {open && (
        <Tabs
          defaultActiveKey="single"
          items={[
            { key: 'single', label: t('proxies.new.tabSingle'), children: <SingleTab onDone={close} /> },
            { key: 'bulk', label: t('proxies.new.tabBulk'), children: <BulkTab onDone={close} /> },
          ]}
        />
      )}
    </Modal>
  );
}
