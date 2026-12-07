import { create } from 'zustand';

import { saveSetting } from '@/db/settings';
import { DEFAULT_SETTINGS, type SettingKey, type Settings } from '@/db/settings-model';

type SettingsState = {
  settings: Settings;
  hydrated: boolean;
  hydrate: (settings: Settings) => void;
  update: <K extends SettingKey>(key: K, value: Settings[K]) => Promise<void>;
};

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  hydrated: false,
  hydrate: (settings) => set({ settings, hydrated: true }),
  update: async (key, value) => {
    const previous = get().settings;
    set({ settings: { ...previous, [key]: value } });
    try {
      await saveSetting(key, value);
    } catch (error) {
      set({ settings: previous });
      throw error;
    }
  },
}));
