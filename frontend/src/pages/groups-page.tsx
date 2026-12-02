import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHead } from '@tuwibu/fluentkit-react';
import { GroupTable } from '@/pages/groups/components/group-table';

export function GroupsPage() {
  const { t } = useTranslation();
  const [total, setTotal] = useState(0);

  return (
    <>
      <PageHead title={t('nav.groups')} summary={t('groups.summary', { count: total })} />
      <GroupTable onTotalChange={setTotal} />
    </>
  );
}
