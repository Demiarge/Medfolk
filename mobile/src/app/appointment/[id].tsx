import { useLocalSearchParams } from 'expo-router';

import { AppointmentEditor } from '@/features/CareForms';

export default function AppointmentScreen() {
  const { id, profileId } = useLocalSearchParams<{ id: string; profileId: string }>();
  return <AppointmentEditor appointmentId={id} profileId={profileId} />;
}
