import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

export function HelpPage() {
  const { t } = useTranslation();
  const steps = [
    [t('help.planYourDay'), t('help.planHint')],
    [t('help.saveARevisedPlan'), t('help.saveHint')],
    [t('help.reviewWhatChanged'), t('help.historyHint')],
    [t('help.recordWhatHappened'), t('help.recordHint')],
    [t('help.captureAndReflect'), t('help.captureHint')],
  ];
  return (
    <article className="grid max-w-3xl gap-6">
      <header>
        <h2 className="db-section-title mb-2">{t('help.gettingStarted')}</h2>
        <p className="text-sm text-muted">{t('help.description')}</p>
      </header>
      {steps.map(([title, text]) => (
        <section key={title}>
          <h3 className="mb-1 font-medium">{title}</h3>
          <p className="text-sm text-muted">{text}</p>
        </section>
      ))}
      <Link to="/planner" className="text-sm text-accent underline">{t('help.openPlanner')}</Link>
      <section className="border-t border-line pt-5">
        <h2 className="mb-1 font-medium">{t('help.focusAndReflectIntent')}</h2>
        <p className="text-sm text-muted">{t('help.intentHint')}</p>
      </section>
      <section>
        <h2 className="mb-1 font-medium">{t('help.keyboardNavigation')}</h2>
        <p className="text-sm text-muted">{t('help.keyboardHint')}</p>
        <p className="mt-2 text-sm text-muted">{t('adjust.help')}</p>
      </section>
    </article>
  );
}
