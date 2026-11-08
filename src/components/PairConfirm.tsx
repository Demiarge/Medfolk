import { useSyncStore } from '@/state/sync-store';
import { strings } from '@/strings';

import { ConfirmDialog } from './ConfirmDialog';

/** "Allow <name> to sync with this phone?", shown on both phones while pairing. */
export function PairConfirm() {
  const confirm = useSyncStore((s) => s.confirm);
  return (
    <ConfirmDialog
      visible={confirm != null}
      title={confirm ? strings.sync.confirmTitle(confirm.peerName) : ''}
      body={strings.sync.confirmBody}
      confirmLabel={strings.sync.allow}
      cancelLabel={strings.common.notNow}
      onConfirm={() => confirm?.resolve(true)}
      onDismiss={() => confirm?.resolve(false)}
    />
  );
}
