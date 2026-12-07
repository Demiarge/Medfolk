import { useLocalSearchParams } from 'expo-router';

import type { AppointmentKind } from '@/domain/constants';
import { AppointmentEditor } from '@/features/CareForms';

export default function NewAppointmentScreen() {
  const { profileId, prescriptionId, kind, date } = useLocalSearchParams<{
    profileId: string;
    prescriptionId?: string;
    kind?: AppointmentKind;
    date?: string;
  }>();
  return (
    <AppointmentEditor
      profileId={profileId}
      prescriptionId={prescriptionId}
      kind={kind}
      date={date}
    />
  );
}
