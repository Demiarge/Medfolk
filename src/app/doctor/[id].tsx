import { useLocalSearchParams } from 'expo-router';

import { DoctorEditor } from '@/features/CareForms';

export default function DoctorScreen() {
  const { id, profileId } = useLocalSearchParams<{ id: string; profileId: string }>();
  return <DoctorEditor doctorId={id} profileId={profileId} />;
}
