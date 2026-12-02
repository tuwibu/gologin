import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHead } from '@tuwibu/fluentkit-react';
import { ProxyTable } from '@/pages/proxies/components/proxy-table';
import { NewProxyModal } from '@/pages/proxies/components/new-proxy-modal';

export function ProxiesPage() {
  const { t } = useTranslation();
  const [total, setTotal] = useState(0);
  const [newOpen, setNewOpen] = useState(false);

  return (
    <>
      <PageHead title={t('nav.proxies')} summary={t('proxies.summary', { count: total })} />
      <ProxyTable onAdd={() => setNewOpen(true)} onTotalChange={setTotal} />
      <NewProxyModal open={newOpen} onOpenChange={setNewOpen} />
    </>
  );
}
