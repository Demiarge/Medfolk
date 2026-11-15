import { useLocalSearchParams } from 'expo-router';

import { DoctorEditor } from '@/features/CareForms';

export default function NewDoctorScreen() {
  const { profileId } = useLocalSearchParams<{ profileId: string }>();
  return <DoctorEditor profileId={profileId} />;
}
