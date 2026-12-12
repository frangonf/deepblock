import { useTranslation } from 'react-i18next';
import { Toaster } from 'sonner';
import { useThemeMode } from '@/hooks/use-theme-mode';

export function ThemedToaster() {
  const { t } = useTranslation();
  const mode = useThemeMode();
  return <Toaster richColors theme={mode} containerAriaLabel={t('app.notifications')}
    toastOptions={{ closeButtonAriaLabel: t('app.dismissNotification') }} />;
}
