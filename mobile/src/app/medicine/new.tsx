import { useProfileFilter } from '@/components/ProfileSwitcher';
import { MedicineForm } from '@/features/MedicineForm';

export default function NewMedicineScreen() {
  const { profile } = useProfileFilter();
  return <MedicineForm defaultProfileId={profile?.id} />;
}
