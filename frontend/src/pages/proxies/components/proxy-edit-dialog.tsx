import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { zodResolver } from '@hookform/resolvers/zod';
import { Form, Modal, ModalActions } from '@tuwibu/fluentkit-react';
import { FormProvider, useForm } from '@/components/form';
import { useProxyMutations, type Proxy } from '../hooks/use-proxies';
import { proxyFormSchema, type ProxyFormValues } from '../schemas';
import { ProxyFields } from './proxy-fields';

function EditForm({ proxy, onClose }: { proxy: Proxy; onClose: () => void }) {
  const { t } = useTranslation();
  const { update } = useProxyMutations();
  const schema = useMemo(() => proxyFormSchema(t), [t]);
  const methods = useForm<ProxyFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: proxy.name === proxy.address ? '' : proxy.name,
      scheme: proxy.scheme === 'socks5' ? 'socks5' : 'http',
      address: proxy.address,
      username: proxy.username,
      password: proxy.password,
    },
  });

  const submit = methods.handleSubmit(async (v) => {
    try {
      await update.mutateAsync({ id: proxy.id, input: { ...v, address: v.address.trim() } });
      onClose();
    } catch {
      // The mutation already toasted the error; keep the dialog open.
    }
  });

  return (
    <>
      <FormProvider {...methods}>
        <Form columns={2} as="div">
          <ProxyFields />
        </Form>
      </FormProvider>
      <div className="mt-4">
        <ModalActions
          cancel={{ label: t('common.cancel'), onClick: onClose, disabled: update.isPending }}
          submit={{ label: t('common.save'), onClick: () => void submit(), loading: update.isPending }}
        />
      </div>
    </>
  );
}

interface ProxyEditDialogProps {
  /** Proxy being edited; null closes the dialog. */
  proxy: Proxy | null;
  onClose: () => void;
}

export function ProxyEditDialog({ proxy, onClose }: ProxyEditDialogProps) {
  const { t } = useTranslation();
  return (
    <Modal open={proxy != null} onOpenChange={(o) => !o && onClose()} size="md" title={t('proxies.edit.title')}>
      {proxy && <EditForm key={proxy.id} proxy={proxy} onClose={onClose} />}
    </Modal>
  );
}
