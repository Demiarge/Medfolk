import Constants from 'expo-constants';
import { useState } from 'react';
import { View } from 'react-native';

import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { FormSection } from '@/components/Fields';
import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { Sheet } from '@/components/Sheet';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

export default function AboutScreen() {
  const theme = useAppTheme();
  const [license, setLicense] = useState(false);
  return (
    <Screen title={strings.about.title} back padBottomInset>
      <View style={{ gap: theme.spacing.xs }}>
        <AppText variant="headline-md">{strings.appName}</AppText>
        <AppText variant="body-lg" tone="variant">
          {strings.settings.version(Constants.expoConfig?.version ?? '?')}
        </AppText>
        <AppText variant="body-lg">{strings.about.tagline}</AppText>
        <AppText variant="body-lg">{strings.settings.aboutHint}</AppText>
        <AppText variant="label-lg">{strings.about.madeBy}</AppText>
      </View>

      <FormSection title={strings.about.license}>
        <ListRow
          icon={icons.about}
          title={strings.about.license}
          subtitle={strings.about.licenseHint}
          trailing={<AppIcon name={icons.chevronRight} color={theme.colors.onSurfaceVariant} />}
          onPress={() => setLicense(true)}
        />
      </FormSection>

      <FormSection title={strings.about.credits}>
        <AppText variant="body-md" tone="variant">
          {strings.about.creditsHint}
        </AppText>
        {strings.about.libraries.map(([name, kind]) => (
          <ListRow key={name} title={name} subtitle={kind} divider />
        ))}
      </FormSection>

      <Sheet visible={license} onDismiss={() => setLicense(false)} title={strings.about.license}>
        <AppText variant="body-md" selectable>
          {strings.about.licenseText}
        </AppText>
      </Sheet>
    </Screen>
  );
}
