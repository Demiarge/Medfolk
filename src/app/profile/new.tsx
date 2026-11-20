import { useRouter } from 'expo-router';
import { useState } from 'react';

import { AppButton } from '@/components/AppButton';
import { ColorSwatches } from '@/components/ColorSwatches';
import { FormSection, TimeField } from '@/components/Fields';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { DAY_SLOTS, type DaySlot } from '@/domain/constants';
import { nextProfileColor } from '@/domain/text';
import { useProfiles } from '@/db/queries';
import { listPeers } from '@/db/repos/peers';
import { createProfile } from '@/db/repos/profiles';
import { showSnackbar } from '@/state/ui-store';
import { useSettingsStore } from '@/state/settings-store';
import { strings } from '@/strings';
import { icons } from '@/theme';

export default function NewProfileScreen() {
  const router = useRouter();
  const profiles = useProfiles();
  const defaults = useSettingsStore((s) => s.settings.defaultSlotMinutes);
  const [name, setName] = useState('');
  const [color, setColor] = useState(() => nextProfileColor(profiles.map((p) => p.color)));
  const [times, setTimes] = useState<Record<DaySlot, number>>(defaults);
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    if (!name.trim()) {
      setError(strings.profiles.nameRequired);
      return;
    }
    const id = createProfile({ name, color, slotMinutes: times });
    router.back();
    if (listPeers().length > 0) {
      showSnackbar(strings.share.newProfile, {
        label: strings.share.shareWith,
        onPress: () => router.push({ pathname: '/profile/[id]', params: { id } }),
      });
    }
  };

  return (
    <Screen
      title={strings.profiles.newTitle}
      back
      padBottomInset
      footer={
        <AppButton label={strings.common.save} icon={icons.check} onPress={save} fullWidth />
      }>
      <FormSection title={strings.profiles.name}>
        <TextField
          label={strings.profiles.name}
          value={name}
          onChangeText={setName}
          placeholder={strings.profiles.namePlaceholder}
          error={error}
          autoFocus
        />
      </FormSection>
      <FormSection title={strings.profiles.color}>
        <ColorSwatches value={color} onChange={setColor} />
      </FormSection>
      <FormSection title={strings.profiles.doseTimes}>
        {DAY_SLOTS.map((slot) => (
          <TimeField
            key={slot}
            label={strings.slots[slot]}
            minute={times[slot]}
            onChange={(minute) => setTimes((t) => ({ ...t, [slot]: minute }))}
          />
        ))}
      </FormSection>
    </Screen>
  );
}
