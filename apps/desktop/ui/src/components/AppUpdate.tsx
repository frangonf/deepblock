import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { checkForUpdate, downloadUpdate, installUpdate } from '@/lib/api';
import { hasUnsavedWork } from '@/lib/dataset';
import { Button } from '@/components/ui/button';

export function AppUpdate() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const check = useMutation({ mutationFn: checkForUpdate });
  const install = useMutation({
    mutationFn: async () => {
      const requireSaved = () => {
        if (hasUnsavedWork(client)) throw new Error(t('update.unsaved'));
      };
      requireSaved();
      await downloadUpdate();
      // The download takes a while. Something may have been typed since.
      requireSaved();
      await installUpdate();
    },
  });
  const update = check.data;
  // A successful install restarts the app, so the button stays busy until then.
  const installing = install.isPending || install.isSuccess;
  const error = check.error ?? install.error;
  return (
    <div className="grid justify-items-start gap-3">
      <p>{t('update.hint')}</p>
      <Button
        variant="outline"
        disabled={check.isPending || installing}
        onClick={() => { install.reset(); check.mutate(); }}
      >
        {check.isPending ? t('update.checking') : t('update.check')}
      </Button>
      <div role="status" className="grid justify-items-start gap-3">
        {update === null && t('update.current')}
        {update && (
          <>
            <p className="text-ink">{t('update.available', { version: update.version })}</p>
            {update.notes && <p className="max-h-60 overflow-auto whitespace-pre-wrap">{update.notes}</p>}
            <p>{t('update.backupHint')}</p>
            <Button disabled={installing} onClick={() => install.mutate()}>
              {installing ? t('update.installing') : t('update.install')}
            </Button>
          </>
        )}
      </div>
      {error && <p role="alert" className="text-danger">{error.message}</p>}
    </div>
  );
}
