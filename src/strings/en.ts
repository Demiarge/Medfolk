export const en = {
  appName: 'Medfolk',
  tabs: {
    today: 'Today',
    calendar: 'Calendar',
    medicines: 'Medicines',
    spending: 'Spending',
  },
  common: {
    settings: 'Settings',
    back: 'Back',
    cancel: 'Cancel',
    save: 'Save',
    undo: 'Undo',
    retry: 'Try again',
  },
  startup: {
    dbErrorTitle: 'Medfolk could not open its data',
    dbErrorHint: 'Close the app and open it again. If this keeps happening, restore a backup.',
  },
  today: {
    title: 'Today',
    emptyTitle: 'No medicines yet',
    emptyHint: 'Add the first one from a prescription.',
  },
  calendar: {
    title: 'Calendar',
    emptyTitle: 'Nothing on the calendar yet',
    emptyHint: 'Doses, doctor visits and refill dates will show here.',
  },
  medicines: {
    title: 'Medicines',
    emptyTitle: 'No medicines yet',
    emptyHint: 'Add the first one from a prescription.',
    add: 'Add medicine',
  },
  spending: {
    title: 'Spending',
    emptyTitle: 'No spending yet',
    emptyHint: 'Prices you add to medicines are totaled here each month.',
  },
  settings: {
    title: 'Settings',
    appearance: 'Appearance',
    appearanceSystem: 'System',
    appearanceSystemHint: 'Follow the phone setting',
    appearanceLight: 'Light',
    appearanceDark: 'Dark',
    about: 'About',
    version: (version: string) => `Version ${version}`,
    aboutHint: 'Reminds and records. Never gives medical advice.',
  },
  comingSoon: 'Coming in the next stage.',
};

export type Strings = typeof en;
