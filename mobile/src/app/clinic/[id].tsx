import { useLocalSearchParams } from 'expo-router';

import { ClinicEditor } from '@/features/CareForms';

export default function ClinicScreen() {
  const { id, profileId } = useLocalSearchParams<{ id: string; profileId: string }>();
  return <ClinicEditor clinicId={id} profileId={profileId} />;
}
