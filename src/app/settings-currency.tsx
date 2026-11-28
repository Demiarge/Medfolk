import { ChipRow, FilterChip } from '@/components/Chips';
import { FormSection } from '@/components/Fields';
import { Screen } from '@/components/Screen';
import { CURRENCIES, currencyInfo } from '@/domain/money';
import { useSettingsStore } from '@/state/settings-store';
import { strings } from '@/strings';

export default function CurrencySettingsScreen() {
  const settings = useSettingsStore((s) => s.settings);
  const update = useSettingsStore((s) => s.update);
  const info = currencyInfo(settings.currency);

  return (
    <Screen title={strings.settings.currency} back padBottomInset>
      <FormSection title={strings.settings.currency}>
        <ChipRow>
          {CURRENCIES.map((c) => (
            <FilterChip
              key={c.code}
              label={`${c.symbol} ${c.code}`}
              selected={settings.currency === c.code}
              onPress={() => void update('currency', c.code)}
            />
          ))}
        </ChipRow>
      </FormSection>
      <FormSection title={strings.settings.currencyStyle}>
        <ChipRow>
          <FilterChip
            label={`${info.symbol}65`}
            selected={settings.currencyStyle === 'symbol'}
            onPress={() => void update('currencyStyle', 'symbol')}
          />
          <FilterChip
            label={`${info.text} 65`}
            selected={settings.currencyStyle === 'text'}
            onPress={() => void update('currencyStyle', 'text')}
          />
        </ChipRow>
      </FormSection>
    </Screen>
  );
}
