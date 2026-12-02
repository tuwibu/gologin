import { useTranslation } from 'react-i18next';
import { Modal, Tabs } from '@tuwibu/fluentkit-react';
import { SingleTab } from './profile-add/single-tab';
import { BulkTab } from './profile-add/bulk-tab';
import { ImportTab } from './profile-add/import-tab';

interface NewProfileModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Create profiles: one at a time, in bulk (prefix + count + proxy list) or imported from `name|proxy` lines. */
export function NewProfileModal({ open, onOpenChange }: NewProfileModalProps) {
  const { t } = useTranslation();
  const close = () => onOpenChange(false);
  return (
    <Modal open={open} onOpenChange={onOpenChange} size="lg" title={t('profiles.new.title')}>
      {/* Mounted only while open, so each reopen starts from a clean form. */}
      {open && (
        <Tabs
          defaultActiveKey="single"
          items={[
            { key: 'single', label: t('profiles.new.tabSingle'), children: <SingleTab onDone={close} /> },
            { key: 'bulk', label: t('profiles.new.tabBulk'), children: <BulkTab onDone={close} /> },
            { key: 'import', label: t('profiles.new.tabImport'), children: <ImportTab onDone={close} /> },
          ]}
        />
      )}
    </Modal>
  );
}
