import { useLocalSearchParams } from 'expo-router';

import { DoctorEditor } from '@/features/CareForms';

export default function DoctorScreen() {
  const { id, profileId, call } = useLocalSearchParams<{
    id: string;
    profileId: string;
    call?: string;
  }>();
  return <DoctorEditor doctorId={id} profileId={profileId} openCall={call === '1'} />;
}
