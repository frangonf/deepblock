import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { draftNamespace } from '@/lib/dataset';
import { Button } from '@/components/ui/button';

export function FirstPlan({ onStart }: { onStart: () => void }) {
  const { t } = useTranslation();
  const key = 'deepblock:guide:' + draftNamespace();
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem(key) === 'seen'; }
    catch { return false; }
  });
  if (hidden) return null;
  const dismiss = () => {
    setHidden(true);
    try { localStorage.setItem(key, 'seen'); }
    catch { /* The guide can still be dismissed for this visit. */ }
  };
  return (
    <aside aria-label={t('guide.title')} className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-line p-3 text-sm">
      <div className="min-w-48 flex-1">
        <strong>{t('guide.title')}</strong>
        <p className="text-muted">{t('guide.hint')}</p>
      </div>
      <Button size="sm" onClick={() => { dismiss(); onStart(); }}>{t('guide.start')}</Button>
      <Button size="sm" variant="ghost" onClick={dismiss}>{t('guide.dismiss')}</Button>
    </aside>
  );
}
