import { displayValue } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useQuery } from "@tanstack/react-query";
import { getIntentHistory } from "@/lib/api";
import { formatMinutes, formatPlanDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
export function IntentHistory({ date }: { date: string }) {
  const { t } = useTranslation();
  const query = useQuery({
    queryKey: ["intent-history", date],
    queryFn: () => getIntentHistory(date),
  });
  return (
    <Card data-testid="intent-history">
      <CardHeader>
        <CardTitle>{t('review.intentHistory')}</CardTitle>
        <CardDescription>
          {t('review.historyHint')} {formatPlanDate(date)}.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {query.isLoading && <p>{t('review.loadingIntentHistory')}</p>}
        {query.error && (
          <p role="alert">
            {query.error.message}{" "}
            <Button onClick={() => void query.refetch()}>{t('app.retry')}</Button>
          </p>
        )}
        {query.data?.length === 0 && (
          <p>{t('review.emptyHistory')}</p>
        )}
        {query.data?.map((snapshot) => (
          <details key={snapshot.version}>
            <summary className="cursor-pointer text-sm">
              {snapshot.recorded_at} {t('review.revision')} {snapshot.revision_id} · {t('counts.block', { count: snapshot.blocks.length })}
            </summary>
            <ul className="mt-2 grid gap-2 text-sm">
              {snapshot.blocks.map((block) => {
                const association = [
                  block.project && `${block.project.name} · ${displayValue(block.project.ownership)}`,
                  block.goal?.label,
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <li key={block.block_id}>
                    {block.start} · {formatMinutes(block.duration)} · {block.label} · {displayValue(block.status)}
                    {association && (
                      <>
                        <br />
                        {association}
                      </>
                    )}
                    {block.next_action && <p>{t('review.nextAction')} {block.next_action}</p>}
                  </li>
                );
              })}
            </ul>
          </details>
        ))}
      </CardContent>
    </Card>
  );
}
