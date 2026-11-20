import { useLocalSearchParams } from 'expo-router';

import { PrescriptionForm } from '@/features/Prescriptions';

export default function EditPrescriptionScreen() {
  const { id, profileId } = useLocalSearchParams<{ id: string; profileId: string }>();
  return <PrescriptionForm prescriptionId={id} profileId={profileId} />;
}
