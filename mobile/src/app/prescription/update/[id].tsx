import { useLocalSearchParams } from 'expo-router';

import { UpdatePrescription } from '@/features/Prescriptions';

export default function UpdatePrescriptionScreen() {
  const { id, profileId } = useLocalSearchParams<{ id: string; profileId: string }>();
  return <UpdatePrescription prescriptionId={id} profileId={profileId} />;
}
