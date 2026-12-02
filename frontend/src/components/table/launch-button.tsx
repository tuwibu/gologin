import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { LaunchButton as FkLaunchButton, type LaunchButtonProps } from '@tuwibu/fluentkit-react';

/** fk Open/Stop control with translated labels (fk defaults are English). */
export function LaunchButton(props: Omit<LaunchButtonProps, 'labels'>) {
  const { t } = useTranslation();
  const labels = useMemo(
    () => ({
      launch: t('profiles.actions.open'),
      launchAria: t('profiles.actions.openAria'),
      stop: t('profiles.actions.close'),
      stopAria: t('profiles.actions.closeAria'),
      loading: t('profiles.actions.starting'),
    }),
    [t],
  );
  return <FkLaunchButton {...props} labels={labels} />;
}
