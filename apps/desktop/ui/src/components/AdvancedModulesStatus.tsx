import { displayValue } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { getModules } from '@/lib/api';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';

export function AdvancedModulesStatus() {
  const { t } = useTranslation();
  const query = useQuery({ queryKey: ['modules'], queryFn: getModules, retry: false });
  return <Card><CardHeader><CardTitle>{t('advancedModulesStatus.optionalModules')}</CardTitle><CardDescription>{t('advancedModulesStatus.description')}</CardDescription></CardHeader>
    <CardContent className="grid gap-2 text-sm text-muted">
      {query.isLoading && <p>{t('advancedModulesStatus.loading')}</p>}
      {query.error && <p role="status">{t('advancedModulesStatus.unavailable')}</p>}
      {query.data?.modules.map((module) => <p key={module.module_id}><span className="capitalize">{displayValue(module.module_id)}</span>: {module.state === 'unconfigured' ? t('advancedModulesStatus.notConfigured') : displayValue(module.state)}</p>)}
    </CardContent></Card>;
}
