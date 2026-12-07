import { useLocalSearchParams } from 'expo-router';

import { Screen } from '@/components/Screen';
import { ProfileDetails } from '@/features/ProfileDetails';

export default function ProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Screen back padBottomInset>
      <ProfileDetails id={id} />
    </Screen>
  );
}
