import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, PageHead } from '@tuwibu/fluentkit-react';
import { ProfileStatusProvider } from '@/pages/profiles/hooks/profile-status-context';
import { ProfileTable } from '@/pages/profiles/components/profile-table/profile-table';
import { NewProfileModal } from '@/pages/profiles/components/new-profile-modal';
import { RunningActionsBar } from '@/pages/profiles/components/running-actions/running-actions-bar';

export function ProfilesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [total, setTotal] = useState(0);
  const [newOpen, setNewOpen] = useState(false);

  return (
    <ProfileStatusProvider>
      <PageHead
        title={t('nav.profiles')}
        summary={t('profiles.summary', { count: total })}
        actions={
          <>
            <RunningActionsBar />
            <Button variant="default" icon="trash" onClick={() => navigate('/profiles/trash')}>
              {t('nav.trash')}
            </Button>
          </>
        }
      />
      <ProfileTable onAdd={() => setNewOpen(true)} onTotalChange={setTotal} />
      <NewProfileModal open={newOpen} onOpenChange={setNewOpen} />
    </ProfileStatusProvider>
  );
}
