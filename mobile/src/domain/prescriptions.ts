import { diffDays, type LocalDate } from './dates';

export type UpdateChoice = 'keep' | 'stop' | 'change';

export type PlannedMedicine = {
  id: string;
  courseStartDate: LocalDate;
  courseDays: number | null;
};

export type MedicineOp =
  | { kind: 'move'; medicineId: string; prescriptionId: string }
  | { kind: 'endToday'; medicineId: string; courseDays: number }
  | { kind: 'pause'; medicineId: string };

/**
 * What "Update prescription" does to the old prescription's medicines.
 * Keep and Change move the medicine to the new prescription (Change then opens its form).
 * Stop ends the course today, so reminders stop from tomorrow; a medicine whose course
 * hasn't started yet can't end before it starts, so it's paused instead.
 */
export function planPrescriptionUpdate(
  medicines: readonly PlannedMedicine[],
  choices: Readonly<Record<string, UpdateChoice>>,
  newPrescriptionId: string,
  today: LocalDate,
): MedicineOp[] {
  const ops: MedicineOp[] = [];
  for (const m of medicines) {
    const choice = choices[m.id] ?? 'keep';
    if (choice === 'stop') {
      if (m.courseStartDate > today) {
        ops.push({ kind: 'pause', medicineId: m.id });
      } else {
        const days = diffDays(m.courseStartDate, today) + 1;
        // A course that already ends before today is left alone.
        if (m.courseDays == null || m.courseDays > days) {
          ops.push({ kind: 'endToday', medicineId: m.id, courseDays: days });
        }
      }
    } else {
      ops.push({ kind: 'move', medicineId: m.id, prescriptionId: newPrescriptionId });
    }
  }
  return ops;
}

export type PrescriptionGroup<M, P> = { prescription: P | null; meds: M[] };

/**
 * Medicines under their prescription, in the order the prescriptions are given; medicines with
 * no prescription (or one that was deleted) come last, under `prescription: null`.
 */
export function groupByPrescription<
  M extends { prescriptionId: string | null },
  P extends { id: string },
>(meds: readonly M[], prescriptions: readonly P[]): PrescriptionGroup<M, P>[] {
  const known = new Set(prescriptions.map((p) => p.id));
  const groups: PrescriptionGroup<M, P>[] = prescriptions
    .map((p) => ({ prescription: p, meds: meds.filter((m) => m.prescriptionId === p.id) }))
    .filter((g) => g.meds.length);
  const loose = meds.filter((m) => !m.prescriptionId || !known.has(m.prescriptionId));
  if (loose.length) groups.push({ prescription: null, meds: loose });
  return groups;
}
