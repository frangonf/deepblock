import { useTranslation } from 'react-i18next';
import { Toaster } from 'sonner';
import { useThemeMode } from '@/hooks/use-theme-mode';

export function ThemedToaster() {
  const { t } = useTranslation();
  const mode = useThemeMode();
  // Stay clear of the planner's Save bar and the choices above it.
  const above = (gap: number) => ({ bottom: `calc(${gap}px + var(--db-save-bar, 0px))` });
  return <Toaster richColors offset={above(24)} mobileOffset={above(16)} theme={mode} containerAriaLabel={t('app.notifications')}
    toastOptions={{ closeButtonAriaLabel: t('app.dismissNotification') }} />;
}
