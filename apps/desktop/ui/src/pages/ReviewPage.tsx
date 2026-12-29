import { suggestionText } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { WorkContext } from '@/components/review/WorkContext';
import { EvidenceReflection } from '@/components/review/EvidenceReflection';
import { isTauriRuntime } from '@/lib/runtime';
import { TransactionHistory } from '@/components/review/TransactionHistory';
import { IntentHistory } from '@/components/review/IntentHistory';
import { ReviewOutcomes } from '@/components/review/ReviewOutcomes';
import { PlanningInsights } from '@/components/review/PlanningInsights';
import { MultiDayReview } from '@/components/review/MultiDayReview';
import { formatPlanDate, titleCase } from '@/lib/utils';
import { DayNavigation } from '@/components/day-navigation';
import { useSelectedDate } from '@/hooks/use-selected-date';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, AlertTriangle, Info } from 'lucide-react';

import { getPlanReview, type VarianceReport, type VarianceSeverity } from '@/lib/api';
import { describeVarianceData } from '@/lib/variance';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

function severityIcon(severity: VarianceSeverity) {
  switch (severity) {
    case 'high':
      return <AlertCircle className="h-5 w-5 text-danger" />;
    case 'medium':
      return <AlertTriangle className="h-5 w-5 text-warning" />;
    case 'low':
      return <Info className="h-5 w-5 text-info" />;
  }
}

function severityTone(severity: VarianceSeverity) {
  switch (severity) {
    case 'high':
      return 'status-danger';
    case 'medium':
      return 'status-warning';
    case 'low':
      return 'status-info';
  }
}

function renderReportData(report: VarianceReport) {
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {describeVarianceData(report).map((fact) => (
        <div key={fact} className="rounded-full border border-line bg-raised px-3 py-1 text-xs text-muted">
          {fact}
        </div>
      ))}
    </div>
  );
}

export function ReviewPage() {
  const { t } = useTranslation();
  const [date, setDate] = useSelectedDate();
  const reviewQuery = useQuery({ queryKey: ['plan', 'review', date], queryFn: () => getPlanReview(date) });

  if (reviewQuery.isLoading) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-muted">{t('review.loadingPlanReview')}</CardContent>
      </Card>
    );
  }

  if (reviewQuery.error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('review.evidenceCoverage')}</CardTitle>
          <CardDescription>{t('review.loadFailed')}</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-danger">{reviewQuery.error.message}</CardContent>
      </Card>
    );
  }

  const review = reviewQuery.data;
  if (!review) return null;

  const observed = review.summary.observed_blocks;
  const coverageKnown = observed !== undefined;
  const noEvidence = coverageKnown ? observed === 0 || review.summary.reviewed_blocks === 0 : review.summary.reviewed_blocks === 0;
  const partial = coverageKnown ? observed < review.summary.reviewed_blocks : review.summary.reviewed_blocks > 0;

  return (
    <div className="grid gap-6">
      <DayNavigation date={date} onChange={setDate} />
      <Card>
        <CardHeader>
          <CardTitle>{t('review.evidenceCoverage')}</CardTitle>
          <CardDescription>
            {t('review.reviewFor')} {formatPlanDate(review.date)} {t('review.revisionPrefix')} {review.revision_id}).
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-6">
          <p className="w-full text-sm text-muted" data-testid="review-coverage">
            {coverageKnown ? t('review.coverage', { observed, count: review.summary.reviewed_blocks }) : t('review.unknownCoverage')}
          </p>
          <div className="flex flex-col">
            <span className="text-2xl font-semibold text-ink">{review.summary.reviewed_blocks}</span>
            <span className="text-xs text-muted">{t('review.plannedBlocks')}</span>
          </div>
          <div className="flex gap-4">
            <div className="flex flex-col items-center justify-center rounded-[var(--db-radius)] bg-danger/10 p-3 px-4">
              <span className="text-xl font-medium text-danger">{noEvidence || (!coverageKnown && review.summary.total_reports === 0) ? t('review.notAssessed') : review.summary.high}</span>
              <span className="text-xs text-danger">{t('review.highVariance')}</span>
            </div>
            <div className="flex flex-col items-center justify-center rounded-[var(--db-radius)] bg-warning/10 p-3 px-4">
              <span className="text-xl font-medium text-warning">{noEvidence || (!coverageKnown && review.summary.total_reports === 0) ? t('review.notAssessed') : review.summary.medium}</span>
              <span className="text-xs text-warning">{t('review.mediumVariance')}</span>
            </div>
            <div className="flex flex-col items-center justify-center rounded-[var(--db-radius)] bg-info/10 p-3 px-4">
              <span className="text-xl font-medium text-info">{noEvidence || (!coverageKnown && review.summary.total_reports === 0) ? t('review.notAssessed') : review.summary.low}</span>
              <span className="text-xs text-info">{t('review.lowVariance')}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      <WorkContext key={`context-${date}`} date={date} />
      {isTauriRuntime() && <EvidenceReflection date={date} />}
      <TransactionHistory key={`transactions-${date}`} date={date} />
      <IntentHistory key={`intent-${date}`} date={date} />
      <ReviewOutcomes key={date} date={date} />
      <PlanningInsights key={`patterns-${date}`} date={date}/>
      <MultiDayReview key={`range-${date}`} date={date} />
      <div className="grid gap-4">
        {review.reports.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center gap-3 p-12 text-center text-muted">
              <div>
                <div className="text-base font-medium text-muted">{noEvidence ? t('review.noRecordedEvidenceYet') : !coverageKnown ? t('review.coverageUnavailable') : partial ? t('review.reviewIsIncomplete') : t('review.noDiscrepancies')}</div>
                <div className="text-sm">{noEvidence ? t('review.missingEvidenceHint') : !coverageKnown ? t('review.unknownCoverageHint') : partial ? t('review.partialReviewHint') : t('review.noDiscrepanciesHint')}</div>
              </div>
            </CardContent>
          </Card>
        ) : (
          review.reports.map((report, index) => (
            <Card key={`${report.block_id}-${index}`}>
              <CardContent className="flex flex-col gap-4 p-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <CardTitle className="text-base">{report.block_label}</CardTitle>
                      {severityIcon(report.severity)}
                    </div>
                    <CardDescription className="mt-1">
                      {report.variance_type === 'focus_mismatch' && report.data.focus_source === 'activitywatch' ? t('review.activityCategoryMix') : titleCase(report.variance_type)}
                    </CardDescription>
                  </div>
                  <div className={`rounded-full border px-3 py-1 text-xs ${severityTone(report.severity)}`}>
                    {titleCase(report.severity)}
                  </div>
                </div>

                <div className="text-sm text-muted">
                  {suggestionText(report.suggestion_code, report.suggestion)}
                </div>

                {renderReportData(report)}
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
