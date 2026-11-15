import { useLocalSearchParams } from 'expo-router';

import { AppointmentEditor } from '@/features/CareForms';

export default function NewAppointmentScreen() {
  const { profileId } = useLocalSearchParams<{ profileId: string }>();
  return <AppointmentEditor profileId={profileId} />;
}
