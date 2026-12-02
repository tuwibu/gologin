import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, PageHead } from '@tuwibu/fluentkit-react';
import { ProfileTrashTable } from '@/pages/profiles/components/profile-table/profile-trash-table';

export function ProfilesTrashPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [total, setTotal] = useState(0);

  return (
    <>
      <PageHead
        title={t('nav.trash')}
        summary={t('profiles.trash.summary', { count: total })}
        actions={
          <Button variant="default" icon="arrow-left" onClick={() => navigate('/profiles')}>
            {t('profiles.trash.back')}
          </Button>
        }
      />
      <ProfileTrashTable onTotalChange={setTotal} />
    </>
  );
}
