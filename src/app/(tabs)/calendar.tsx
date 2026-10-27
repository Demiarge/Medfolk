import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { strings } from '@/strings';
import { icons } from '@/theme';

export default function CalendarScreen() {
  return (
    <Screen title={strings.calendar.title} showSettings>
      <EmptyState
        icon={icons.tabCalendarInactive}
        title={strings.calendar.emptyTitle}
        hint={strings.calendar.emptyHint}
      />
    </Screen>
  );
}
