import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Form } from '@tuwibu/fluentkit-react';
import { FormProvider, useForm } from '@/components/form';
import { useProxyMutations } from '../../hooks/use-proxies';
import { PROXY_FORM_DEFAULTS, proxyFormSchema, type ProxyFormValues } from '../../schemas';
import { ProxyFields } from '../proxy-fields';

/** New single proxy form. */
export function SingleTab({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const { create } = useProxyMutations();
  const schema = useMemo(() => proxyFormSchema(t), [t]);
  const methods = useForm<ProxyFormValues>({ resolver: zodResolver(schema), defaultValues: PROXY_FORM_DEFAULTS });

  const submit = methods.handleSubmit(async (v) => {
    try {
      await create.mutateAsync({ ...v, address: v.address.trim() });
      onDone();
    } catch {
      // The mutation already toasted the error; keep the form open for another attempt.
    }
  });

  return (
    <FormProvider {...methods}>
      <Form columns={2} as="div">
        <ProxyFields />
      </Form>
      <div className="flex justify-end mt-4">
        <Button variant="primary" loading={create.isPending} onClick={() => void submit()}>
          {t('proxies.new.create')}
        </Button>
      </div>
    </FormProvider>
  );
}
