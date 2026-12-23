import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { checkForUpdate, downloadUpdate, installUpdate } from '@/lib/api';
import { hasUnsavedWork } from '@/lib/dataset';
import { Button } from '@/components/ui/button';

// Both run only on a click. The query cache keeps them going on other pages.
const onRequest = { enabled: false, retry: false, gcTime: Infinity, staleTime: Infinity, networkMode: 'always' } as const;
const downloadKey = ['app-update-download'];

export function AppUpdate() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const check = useQuery({ ...onRequest, queryKey: ['app-update'], queryFn: checkForUpdate });
  const download = useQuery({
    ...onRequest,
    queryKey: downloadKey,
    queryFn: async () => {
      await downloadUpdate();
      toast.success(t('update.readyNotice'));
      return true;
    },
  });
  const install = useMutation({
    mutationFn: async () => {
      if (hasUnsavedWork(client)) throw new Error(t('update.unsaved'));
      await installUpdate();
    },
  });
  const update = check.data;
  // A successful install restarts the app, so the button stays busy until then.
  const restarting = install.isPending || install.isSuccess;
  const error = [check, download].find((step) => step.error && !step.isFetching)?.error ?? install.error;
  return (
    <div className="grid justify-items-start gap-3">
      <p>{t('update.hint')}</p>
      {!download.data && (
        <Button
          variant="outline"
          disabled={check.isFetching || download.isFetching}
          onClick={() => { client.removeQueries({ queryKey: downloadKey }); void check.refetch(); }}
        >
          {check.isFetching ? t('update.checking') : t('update.check')}
        </Button>
      )}
      <div role="status" className="grid justify-items-start gap-3">
        {!check.isFetching && update === null && t('update.current')}
        {!check.isFetching && update && (
          <>
            <p className="text-ink">{t(download.data ? 'update.ready' : 'update.available', { version: update.version })}</p>
            {update.notes && <p className="max-h-60 overflow-auto whitespace-pre-wrap">{update.notes}</p>}
            {download.data ? (
              <>
                <p>{t('update.backupHint')}</p>
                <Button disabled={restarting} onClick={() => install.mutate()}>
                  {restarting ? t('update.restarting') : t('update.restart')}
                </Button>
              </>
            ) : (
              <>
                <Button disabled={download.isFetching} onClick={() => void download.refetch()}>
                  {download.isFetching ? t('update.downloading') : t('update.download')}
                </Button>
                {download.isFetching && <p>{t('update.keepWorking')}</p>}
              </>
            )}
          </>
        )}
      </div>
      {error && <p role="alert" className="text-danger">{error.message}</p>}
    </div>
  );
}
