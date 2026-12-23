import { displayValue } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { getModules } from '@/lib/api';

export function AdvancedModulesStatus() {
  const { t } = useTranslation();
  const query = useQuery({ queryKey: ['modules'], queryFn: getModules, retry: false });
  return (
    <details className="text-sm text-muted">
      <summary className="cursor-pointer font-medium text-ink">{t('advancedModulesStatus.optionalModules')}</summary>
      <div className="mt-2 grid gap-2">
        <p>{t('advancedModulesStatus.description')}</p>
        {query.isLoading && <p>{t('advancedModulesStatus.loading')}</p>}
        {query.error && <p role="status">{t('advancedModulesStatus.unavailable')}</p>}
        {query.data?.modules.map((module) => (
          <p key={module.module_id}>
            <span className="capitalize">{displayValue(module.module_id)}</span>: {module.state === 'unconfigured' ? t('advancedModulesStatus.notConfigured') : displayValue(module.state)}
          </p>
        ))}
      </div>
    </details>
  );
}
