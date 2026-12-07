import { uniqueName } from '@/domain/text';
import { useProfiles } from '@/db/queries';
import { useSyncStore } from '@/state/sync-store';
import { strings } from '@/strings';

import { ConfirmDialog } from './ConfirmDialog';

/**
 * "Allow <name> to sync with this phone?" with what each phone shares, shown on both phones
 * while pairing. Allow here also accepts those profiles.
 */
export function PairConfirm() {
  const confirm = useSyncStore((s) => s.confirm);
  const profiles = useProfiles();
  const list = (items: { name: string }[]) =>
    items.length ? items.map((p) => p.name).join(', ') : strings.sync.nothing;

  const lines: string[] = [];
  if (confirm) {
    lines.push(strings.sync.theyShare(list(confirm.theirShares)));
    lines.push(strings.sync.youShare(list(confirm.myShares)));
    const names = profiles.map((p) => p.name);
    for (const p of confirm.theirShares) {
      // Same name, different person: it arrives numbered (see dedupeReceivedProfile).
      if (profiles.some((mine) => mine.id === p.id)) continue;
      const next = uniqueName(p.name, names);
      if (next !== p.name) lines.push(strings.sync.duplicateName(p.name, next));
    }
    lines.push(strings.sync.confirmBody);
  }

  return (
    <ConfirmDialog
      visible={confirm != null}
      cancelable={false}
      title={confirm ? strings.sync.confirmTitle(confirm.peerName) : ''}
      body={lines.join('\n\n')}
      confirmLabel={strings.sync.allow}
      cancelLabel={strings.common.notNow}
      onConfirm={() => confirm?.resolve(true)}
      onDismiss={() => confirm?.resolve(false)}
    />
  );
}
