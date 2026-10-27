import { useState } from 'react';
import { FAB, Snackbar } from 'react-native-paper';

import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

export default function MedicinesScreen() {
  const theme = useAppTheme();
  const [notice, setNotice] = useState(false);

  // TODO(stage 1): open the add-medicine form
  const onAdd = () => setNotice(true);

  return (
    <Screen
      title={strings.medicines.title}
      showSettings
      overlay={
        <>
          <FAB
            icon={icons.add}
            label={strings.medicines.add}
            onPress={onAdd}
            color={theme.colors.onPrimary}
            rippleColor={theme.colors.ripple}
            accessibilityLabel={strings.medicines.add}
            style={{
              position: 'absolute',
              right: theme.spacing.base,
              bottom: theme.spacing.base,
              backgroundColor: theme.colors.primary,
              borderRadius: theme.radius.xl,
            }}
          />
          <Snackbar
            visible={notice}
            onDismiss={() => setNotice(false)}
            duration={3000}
            style={{ borderRadius: theme.radius.sm }}>
            {strings.comingSoon}
          </Snackbar>
        </>
      }>
      <EmptyState
        icon={icons.tabMedicines}
        title={strings.medicines.emptyTitle}
        hint={strings.medicines.emptyHint}
      />
    </Screen>
  );
}
