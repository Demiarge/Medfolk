import { format } from 'date-fns';

import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { strings } from '@/strings';
import { medicineTypeIcons } from '@/theme';

export default function TodayScreen() {
  return (
    <Screen title={strings.today.title} subtitle={format(new Date(), 'EEEE, d MMMM')} showSettings>
      <EmptyState
        icon={medicineTypeIcons.tablet}
        title={strings.today.emptyTitle}
        hint={strings.today.emptyHint}
      />
    </Screen>
  );
}
