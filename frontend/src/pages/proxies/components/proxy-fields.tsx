import { useTranslation } from 'react-i18next';
import type { Option } from '@tuwibu/fluentkit-react';
import { FormInput, FormSelect } from '@/components/form';
import { PROXY_SCHEMES } from '../schemas';

const SCHEME_OPTIONS: Option[] = PROXY_SCHEMES.map((s) => ({ value: s, label: s.toUpperCase() }));

/** Scheme select, shared with the bulk import form (field name `scheme`). */
export function SchemeField() {
  const { t } = useTranslation();
  return <FormSelect name="scheme" label={t('proxies.field.scheme')} options={SCHEME_OPTIONS} required />;
}

/** Fields of one saved proxy: name, scheme, address, credentials. Names match ProxyFormValues. */
export function ProxyFields() {
  const { t } = useTranslation();
  return (
    <>
      <SchemeField />
      <FormInput name="address" label={t('proxies.field.address')} required autoFocus placeholder="1.2.3.4:8080" />
      <FormInput name="username" label={t('proxies.field.username')} autoComplete="off" />
      <FormInput name="password" type="password" label={t('proxies.field.password')} autoComplete="new-password" />
      <FormInput name="name" label={t('proxies.field.name')} hint={t('proxies.field.nameHint')} span="full" />
    </>
  );
}
