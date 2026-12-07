import { and, eq, isNull, sql } from 'drizzle-orm';

import type { FileMimeType, PhotoOwnerType } from '@/domain/constants';

import { photos } from '../schema';
import { write } from '../write';

export type PhotoRowInput = {
  id: string;
  ownerType: PhotoOwnerType;
  ownerId: string;
  profileId: string;
  fileName: string;
  byteSize: number;
  sha256: string;
  width: number;
  height: number;
  mimeType?: FileMimeType;
  displayName?: string | null;
};

export function addPhotoRow(input: PhotoRowInput) {
  write((w) => {
    const last = w.tx
      .select({ max: sql<number | null>`max(${photos.sortOrder})` })
      .from(photos)
      .where(and(eq(photos.ownerId, input.ownerId), isNull(photos.deletedAt)))
      .get();
    w.tx
      .insert(photos)
      .values({ ...input, sortOrder: (last?.max ?? -1) + 1, ...w.created() })
      .run();
  });
}

export function deletePhotoRow(id: string) {
  write((w) => {
    w.tx.update(photos).set(w.deleted()).where(eq(photos.id, id)).run();
  });
}
