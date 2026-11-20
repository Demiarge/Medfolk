import { useLocalSearchParams } from 'expo-router';

import { PrescriptionForm } from '@/features/Prescriptions';

export default function NewPrescriptionScreen() {
  const { profileId } = useLocalSearchParams<{ profileId: string }>();
  return <PrescriptionForm profileId={profileId} />;
}
