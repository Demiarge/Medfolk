import { useRouter } from 'expo-router';
import { useState } from 'react';

import { AppButton } from '@/components/AppButton';
import { Avatar } from '@/components/Avatar';
import { FormSection, TimeField } from '@/components/Fields';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { DAY_SLOTS, type DaySlot } from '@/domain/constants';
import { nextEmoji } from '@/domain/avatars';
import { useProfiles } from '@/db/queries';
import { listPeers } from '@/db/repos/peers';
import { createProfile } from '@/db/repos/profiles';
import { AvatarPicker } from '@/features/AvatarPicker';
import { savePhoto, type PickedPhoto } from '@/features/photos';
import { showSnackbar } from '@/state/ui-store';
import { useSettingsStore } from '@/state/settings-store';
import { strings } from '@/strings';
import { icons } from '@/theme';

export default function NewProfileScreen() {
  const router = useRouter();
  const profiles = useProfiles();
  const defaults = useSettingsStore((s) => s.settings.defaultSlotMinutes);
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState(() =>
    nextEmoji(profiles.flatMap((p) => (p.avatar.kind === 'emoji' ? [p.avatar.emoji] : []))),
  );
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [saving, setSaving] = useState(false);
  const [times, setTimes] = useState<Record<DaySlot, number>>(defaults);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!name.trim()) {
      setError(strings.profiles.nameRequired);
      return;
    }
    if (saving) return;
    setSaving(true);
    const id = createProfile({ name, emoji, slotMinutes: times });
    // A synced photo row: other phones start with this picture when the profile is shared.
    if (photo) {
      await savePhoto({ picked: photo, ownerType: 'avatar', ownerId: id, profileId: id }).catch(
        () => showSnackbar(strings.photos.failed),
      );
    }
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
        <AppButton
          label={strings.common.save}
          icon={icons.check}
          onPress={() => void save()}
          disabled={saving}
          fullWidth
        />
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
      <FormSection title={strings.profiles.picture}>
        <Avatar
          name={name}
          avatar={photo ? { kind: 'uri', uri: photo.uri } : { kind: 'emoji', emoji }}
          size="profile"
        />
        <AvatarPicker
          selected={photo ? null : emoji}
          onEmoji={(e) => {
            setEmoji(e);
            setPhoto(null);
          }}
          onPhoto={setPhoto}
        />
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
