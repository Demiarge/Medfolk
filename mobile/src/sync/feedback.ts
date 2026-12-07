import { showSnackbar } from '@/state/ui-store';
import { strings } from '@/strings';

import type { ShareEvent } from './sharing';

/** Snackbars for share answers that arrived, by Wi-Fi or over the internet. */
export function announceShareEvents(peerName: string, events: readonly ShareEvent[]) {
  for (const e of events) {
    if (e.kind === 'accepted') showSnackbar(strings.share.acceptedBy(peerName));
    if (e.kind === 'declined') showSnackbar(strings.share.declinedBy(peerName, e.name));
    if (e.kind === 'unshared' && !e.askKeepOrRemove) {
      showSnackbar(strings.share.stoppedBy(peerName, e.name));
    }
  }
}
