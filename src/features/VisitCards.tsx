import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/AppButton';
import { AppIcon } from '@/components/AppIcon';
import { AppText } from '@/components/AppText';
import { StatusChip } from '@/components/StatusChip';
import { todayLocal } from '@/domain/dates';
import { visitsForToday } from '@/domain/visits';
import { useProfiles } from '@/db/queries';
import {
  markAppointmentDone,
  useAppointments,
  useClinics,
  useContacts,
  useDoctors,
  type Appointment,
} from '@/db/repos/care';
import { useNow } from '@/hooks/use-now';
import { strings } from '@/strings';
import { icons, useAppTheme } from '@/theme';

import { CallSheet } from './Contacts';
import { useVisitWhen } from './Prescriptions';

/** Visits in the next 3 days, and revisits whose date passed without being handled. */
export function VisitCards({ profileId }: { profileId?: string }) {
  const router = useRouter();
  const theme = useAppTheme();
  const now = useNow();
  const today = todayLocal(now);
  const when = useVisitWhen();
  const profiles = useProfiles();
  const all = useAppointments(profileId);
  const doctors = useDoctors();
  const clinics = useClinics();
  const contacts = useContacts();
  const [calling, setCalling] = useState<Appointment | null>(null);
  const { soon, passed } = visitsForToday(
    all.filter((a) => profiles.some((p) => p.id === a.profileId)),
    today,
  );
  if (!soon.length && !passed.length) return null;

  const doctorOf = (a: Appointment) => doctors.find((d) => d.id === a.doctorId);
  const clinicOf = (a: Appointment) =>
    clinics.find((c) => c.id === (a.clinicId ?? doctorOf(a)?.clinicId));
  const open = (a: Appointment) =>
    a.prescriptionId
      ? router.push({
          pathname: '/prescription/[id]',
          params: { id: a.prescriptionId, profileId: a.profileId },
        })
      : router.push({
          pathname: '/appointment/[id]',
          params: { id: a.id, profileId: a.profileId },
        });

  const card = (a: Appointment, late: boolean) => {
    const doctor = doctorOf(a);
    const clinic = clinicOf(a);
    const who = profileId ? null : profiles.find((p) => p.id === a.profileId)?.name;
    return (
      <View
        key={a.id}
        style={{
          gap: theme.spacing.sm,
          padding: theme.spacing.base,
          borderRadius: theme.radius.lg,
          backgroundColor: late ? theme.colors.warningContainer : theme.colors.surfaceRaised,
        }}>
        <View style={[styles.row, { gap: theme.spacing.sm }]}>
          <AppIcon
            name={a.kind === 'revisit' ? icons.revisit : icons.appointment}
            color={late ? theme.colors.onWarningContainer : theme.colors.info}
          />
          <AppText
            variant="label-lg"
            style={[styles.flex, late ? { color: theme.colors.onWarningContainer } : null]}>
            {strings.visits.title(strings.visits.kinds[a.kind], doctor?.name ?? null)}
          </AppText>
        </View>
        {late ? <StatusChip kind="due" label={strings.visits.passed} /> : null}
        <AppText
          variant="body-lg"
          style={late ? { color: theme.colors.onWarningContainer } : undefined}>
          {[when(a, today), clinic?.name, who].filter(Boolean).join(' · ')}
        </AppText>
        <View style={[styles.row, styles.wrap, { gap: theme.spacing.sm }]}>
          {late ? (
            <>
              <AppButton
                label={strings.visits.done}
                icon={icons.check}
                onPress={() => {
                  if (a.prescriptionId) {
                    router.push({
                      pathname: '/prescription/update/[id]',
                      params: { id: a.prescriptionId, profileId: a.profileId },
                    });
                  } else {
                    markAppointmentDone(a.id);
                  }
                }}
              />
              <AppButton
                variant="secondary"
                label={strings.visits.reschedule}
                icon={icons.date}
                onPress={() =>
                  router.push({
                    pathname: '/appointment/[id]',
                    params: { id: a.id, profileId: a.profileId },
                  })
                }
              />
            </>
          ) : (
            <>
              {doctor || clinic ? (
                <AppButton
                  label={strings.visits.callClinic}
                  icon={icons.call}
                  onPress={() => setCalling(a)}
                />
              ) : null}
              <AppButton variant="secondary" label={strings.visits.open} onPress={() => open(a)} />
            </>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={{ gap: theme.spacing.md, marginBottom: theme.spacing.md }}>
      {passed.map((a) => card(a, true))}
      {soon.map((a) => card(a, false))}
      <CallSheet
        visible={calling != null}
        onDismiss={() => setCalling(null)}
        title={strings.contacts.sheetTitle(
          (calling && (clinicOf(calling)?.name ?? doctorOf(calling)?.name)) || '',
        )}
        doctor={calling ? doctorOf(calling) : null}
        clinic={calling ? clinicOf(calling) : null}
        contacts={contacts}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexWrap: 'wrap' },
  flex: { flex: 1 },
});
