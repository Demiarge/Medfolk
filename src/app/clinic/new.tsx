import { useLocalSearchParams } from 'expo-router';

import { ClinicEditor } from '@/features/CareForms';

export default function NewClinicScreen() {
  const { profileId } = useLocalSearchParams<{ profileId: string }>();
  return <ClinicEditor profileId={profileId} />;
}
