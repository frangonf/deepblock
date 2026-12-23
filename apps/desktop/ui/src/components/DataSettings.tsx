import { Exchange } from './Exchange';
import { useTranslation } from 'react-i18next';
import { translate, locale, language } from '@/i18n';
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  commitImport,
  downloadBundle,
  getStorageStatus,
  nativeImportPreview,
  previewImport,
  previewRecovery,
  type ImportPreview,
  type StorageCounts,
} from "@/lib/api";
import { draftNamespace, pendingDrafts, hasDirtyForms } from "@/lib/dataset";
import { invokeTauriCommand, isTauriRuntime } from "@/lib/runtime";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

function countDescription(value: StorageCounts) {
  return new Intl.ListFormat(locale()).format([
    translate('counts.day', { count: value.days }),
    translate('counts.revision', { count: value.revisions }),
    translate('counts.intent_snapshot', { count: value.intent_snapshots }),
    translate('counts.backlog_item', { count: value.backlog_items }),
    translate('counts.project', { count: value.projects }),
    translate('counts.goal', { count: value.goals }),
    translate('counts.note', { count: value.notes }),
  ]);
}
export function DataSettings() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const picker = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [notice, setNotice] = useState("");
  const status = useQuery({
    queryKey: ["storage-status"],
    queryFn: getStorageStatus,
  });
  const select = useMutation({
    mutationFn: async (file: File | "recovery" | "native") =>
      file === "recovery"
        ? previewRecovery()
        : file === "native"
          ? nativeImportPreview()
          : previewImport(file),
    onSuccess: (result) => {
      setPreview(result);
      setConfirmed(false);
    },
  });
  const download = useMutation({
    mutationFn: downloadBundle,
    onSuccess: (saved) =>
      setNotice(saved ? t('dataSettings.downloadComplete') : t('dataSettings.saveCancelled')),
  });
  const restore = useMutation({
    mutationFn: async () => {
      const cacheDrafts = client
        .getQueryCache()
        .findAll({ queryKey: ["note-draft", draftNamespace()] })
        .some((q) => q.state.data != null);
      if (
        pendingDrafts() ||
        cacheDrafts ||
        hasDirtyForms() ||
        client.isMutating() > 1
      )
        throw new Error(
          t('dataSettings.unsavedWarning'),
        );
      if (!preview || !confirmed) throw new Error(t('dataSettings.confirmFirst'));
      return commitImport(preview.preview_id);
    },
  });
  const recoverDrafts = async () => {
    const entries: Record<string, string | null> = {};
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (
        key &&
        (key.startsWith("deepblock.note-draft.") ||
          key.startsWith("deepblock.planner-draft."))
      )
        entries[key] = sessionStorage.getItem(key);
    }
    for (const query of client
      .getQueryCache()
      .findAll({ queryKey: ["note-draft"] })) {
      if (query.state.data != null)
        entries[`query:${JSON.stringify(query.queryKey)}`] = JSON.stringify(query.state.data);
    }
    const content = JSON.stringify(entries, null, 2);
    if (isTauriRuntime()) {
      const saved = await invokeTauriCommand<boolean>("desktop_export_drafts", {
        content,
        language: language(),
      });
      if (!saved) {
        setNotice(t('dataSettings.saveCancelled'));
        return;
      }
    } else {
      const url = URL.createObjectURL(
        new Blob([content], { type: "application/json" }),
      );
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "deepblock-unsaved-drafts.json";
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    setNotice(
      t('dataSettings.exportedDrafts'),
    );
  };
  const error = select.error || download.error || restore.error || status.error;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('dataSettings.data')}</CardTitle>
        <CardDescription>
          {t('dataSettings.bundleDescription')}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={download.isPending}
            onClick={() => download.mutate(false)}
          >
            {t('dataSettings.exportBundle')}
          </Button>
          <Button
            disabled={select.isPending || !status.data}
            onClick={() =>
              isTauriRuntime()
                ? select.mutate("native")
                : picker.current?.click()
            }
          >
            {t('dataSettings.importBundle')}
          </Button>
        </div>
        <Exchange preview={value=>{setConfirmed(false);setPreview(value);}}/>
        <input
          ref={picker}
          type="file"
          accept=".zip,.json"
          aria-label={t('dataSettings.importFile')}
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) select.mutate(file);
            event.target.value = "";
          }}
        />
        <p className="text-sm text-muted">
          {status.data?.recovery_available
            ? t('dataSettings.recoveryAvailable')
            : t('dataSettings.automaticRecovery')}
        </p>
        {status.data?.recovery_available && (
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={download.isPending}
              onClick={() => download.mutate(true)}
            >
              {t('dataSettings.downloadRecovery')}
            </Button>
            <Button
              disabled={select.isPending}
              onClick={() => select.mutate("recovery")}
            >
              {t('dataSettings.restoreRecovery')}
            </Button>
          </div>
        )}
        <p className="text-sm text-muted">
          {t('dataSettings.draftsDescription')}
        </p>
        <Button
          variant="outline"
          onClick={() =>
            void recoverDrafts().catch((error: unknown) =>
              setNotice(String(error)),
            )
          }
        >
          {t('dataSettings.exportUnsavedDrafts')}
        </Button>
        {(select.isPending || download.isPending) && (
          <p role="status">{t('dataSettings.preparingBundle')}</p>
        )}
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error.message}</p>}
        <Dialog
          open={preview != null}
          onOpenChange={(open) => {
            if (!open && !restore.isPending) {
              setPreview(null);
              restore.reset();
            }
          }}
        >
          <DialogContent>
            <DialogTitle>{t('dataSettings.replaceSavedData')}</DialogTitle>
            <DialogDescription>
              {t('dataSettings.replaceWarning')}
            </DialogDescription>
            {preview && (
              <div className="my-4 grid gap-3 text-sm">
                <p>{t('dataSettings.current')} {countDescription(preview.current)}</p>
                <p>{t('dataSettings.incoming')} {countDescription(preview.incoming)}</p>
                <p>
                  {t('dataSettings.incomingDates')} {preview.incoming.first_date ?? t('dataSettings.none')} –{" "}
                  {preview.incoming.last_date ?? t('dataSettings.none')}
                </p>
                <p>
                  {t('dataSettings.noteChanges', {
                    added: preview.notes_added.length,
                    overwritten: preview.notes_overwritten.length,
                    removed: preview.notes_removed.length,
                  })}
                </p>
                {preview.notes_removed.length > 0 && (
                  <p>{t('dataSettings.removedNoteDates')} {preview.notes_removed.join(", ")}</p>
                )}
                <p>
                  {preview.configuration_included
                    ? t('dataSettings.skippedConfig')
                    : t('dataSettings.missingConfig')}
                </p>
                <label className="flex gap-2">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  {t('dataSettings.confirmReplacement')}
                </label>
              </div>
            )}
            {restore.error && <p role="alert">{restore.error.message}</p>}
            <div className="mt-4 flex gap-2">
              <Button
                variant="outline"
                disabled={restore.isPending}
                onClick={() => {
                  setPreview(null);
                  restore.reset();
                }}
              >
                {t('dataSettings.cancel')}
              </Button>
              <Button
                disabled={!confirmed || restore.isPending}
                onClick={() => restore.mutate()}
              >
                {restore.isPending ? t('dataSettings.replacing') : t('dataSettings.replaceData')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
