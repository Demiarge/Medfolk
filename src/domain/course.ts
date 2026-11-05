import { addDays, diffDays, type LocalDate } from './dates';

export type Course = {
  startDate: LocalDate;
  /** null = ongoing */
  days: number | null;
};

export function courseEndDate(course: Course): LocalDate | null {
  return course.days == null ? null : addDays(course.startDate, course.days - 1);
}

/** 1-based day number; 0 or less before the course starts. */
export function courseDay(course: Course, today: LocalDate): number {
  return diffDays(course.startDate, today) + 1;
}

export function isCourseActiveOn(course: Course, date: LocalDate): boolean {
  if (date < course.startDate) return false;
  const end = courseEndDate(course);
  return end == null || date <= end;
}

export function isCourseFinished(course: Course, today: LocalDate): boolean {
  const end = courseEndDate(course);
  return end != null && today > end;
}
