import { useLocalSearchParams } from 'expo-router';

import { EmergencyEditor } from '@/features/CareForms';

export default function EmergencyScreen() {
  const { profileId } = useLocalSearchParams<{ profileId: string }>();
  return <EmergencyEditor profileId={profileId} />;
}
