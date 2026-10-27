import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { strings } from '@/strings';
import { icons } from '@/theme';

export default function SpendingScreen() {
  return (
    <Screen title={strings.spending.title} showSettings>
      <EmptyState
        icon={icons.tabSpendingInactive}
        title={strings.spending.emptyTitle}
        hint={strings.spending.emptyHint}
      />
    </Screen>
  );
}
