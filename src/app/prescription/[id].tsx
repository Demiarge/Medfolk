import { useLocalSearchParams } from 'expo-router';

import { PrescriptionDetail } from '@/features/Prescriptions';

export default function PrescriptionScreen() {
  const { id, profileId, change, call } = useLocalSearchParams<{
    id: string;
    profileId: string;
    change?: string;
    call?: string;
  }>();
  return (
    <PrescriptionDetail
      prescriptionId={id}
      profileId={profileId}
      change={change ? change.split(',').filter((c) => c && c !== '-') : undefined}
      openCall={call === '1'}
    />
  );
}
