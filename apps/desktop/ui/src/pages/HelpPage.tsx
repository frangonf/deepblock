import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
export function HelpPage() {
  const { t } = useTranslation();
  const steps = [
    [t('help.planYourDay'), t('help.planHint')],
    [t('help.saveARevisedPlan'), t('help.saveHint')],
    [t('help.reviewWhatChanged'), t('help.historyHint')],
    [t('help.recordWhatHappened'), t('help.recordHint')],
    [t('help.captureAndReflect'), t('help.captureHint')],
  ];
  return <div className="grid max-w-3xl gap-6"><Card><CardHeader><CardTitle>{t('help.gettingStarted')}</CardTitle><CardDescription>{t('help.description')}</CardDescription></CardHeader><CardContent className="grid gap-5">{steps.map(([title, text]) => <section key={title}><h2 className="mb-1 font-medium">{title}</h2><p className="text-sm text-muted">{text}</p></section>)}<Link to="/planner" className="text-sm text-accent underline">{t('help.openPlanner')}</Link></CardContent></Card><Card><CardHeader><CardTitle>{t('help.focusAndReflectIntent')}</CardTitle></CardHeader><CardContent className="text-sm text-muted">{t('help.intentHint')}</CardContent></Card><Card><CardHeader><CardTitle>{t('help.keyboardNavigation')}</CardTitle></CardHeader><CardContent className="text-sm text-muted">{t('help.keyboardHint')}</CardContent></Card></div>;
}
