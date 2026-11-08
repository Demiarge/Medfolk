import { useState } from 'react';

import { ConfirmDialog } from '@/components/ConfirmDialog';
import { GroupTitle, ListRow } from '@/components/ListRow';
import { todayLocal } from '@/domain/dates';
import { formatLongDate } from '@/format';
import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';
import { icons } from '@/theme';

import {
  discardPicked,
  exportBackup,
  pickBackup,
  restoreBackup,
  type PickedBackup,
} from './backup';

type Ready = Extract<PickedBackup, { ok: true }>;

export function BackupSettings() {
  const [busy, setBusy] = useState<'export' | 'restore' | null>(null);
  const [pending, setPending] = useState<Ready | null>(null);

  const onExport = () => {
    if (busy) return;
    setBusy('export');
    exportBackup()
      .then((r) => r === 'unavailable' && showSnackbar(strings.backup.noSharing))
      .catch(() => showSnackbar(strings.backup.failed))
      .finally(() => setBusy(null));
  };

  const onPick = () => {
    if (busy) return;
    setBusy('restore');
    pickBackup()
      .then((picked) => {
        if (picked.ok) setPending(picked);
        else if (picked.problem !== 'cancelled') showSnackbar(strings.backup[picked.problem]);
      })
      .catch(() => showSnackbar(strings.backup.notBackup))
      .finally(() => setBusy(null));
  };

  const onRestore = () => {
    const picked = pending;
    setPending(null);
    if (!picked) return;
    setBusy('restore');
    restoreBackup(picked)
      .then(() => showSnackbar(strings.backup.restored))
      .catch(() => {
        discardPicked(picked);
        showSnackbar(strings.backup.failed);
      })
      .finally(() => setBusy(null));
  };

  return (
    <>
      <GroupTitle>{strings.backup.group}</GroupTitle>
      <ListRow
        icon={icons.export}
        title={busy === 'export' ? strings.backup.exporting : strings.backup.export}
        subtitle={strings.backup.exportHint}
        onPress={onExport}
        divider
      />
      <ListRow
        icon={icons.backup}
        title={busy === 'restore' ? strings.backup.restoring : strings.backup.restore}
        subtitle={strings.backup.restoreHint}
        onPress={onPick}
      />
      <ConfirmDialog
        visible={pending != null}
        title={strings.backup.restoreTitle}
        body={
          pending
            ? strings.backup.restoreBody(
                formatLongDate(todayLocal(pending.backup.createdAt)),
                pending.backup.deviceName,
                pending.counts.profiles,
                pending.counts.medicines,
              )
            : undefined
        }
        confirmLabel={strings.backup.restoreConfirm}
        destructive
        onDismiss={() => {
          if (pending) discardPicked(pending);
          setPending(null);
        }}
        onConfirm={onRestore}
      />
    </>
  );
}
