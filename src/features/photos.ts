import { randomUUID } from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import type { PhotoOwnerType } from '@/domain/constants';
import { checkPdf, storedFileName } from '@/domain/files';
import type { Photo } from '@/db/queries';
import { addPhotoRow, deletePhotoRow } from '@/db/repos/photos';

// Prescriptions keep more pixels so handwriting stays readable.
const LONG_SIDE: Record<PhotoOwnerType, number> = { medicine: 1000, prescription: 1600 };
const JPEG_QUALITY = 0.7;

export type PickedPhoto = { uri: string; width: number; height: number };

export function photosDirectory(): Directory {
  const dir = new Directory(Paths.document, 'photos');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

export function photoFile(fileName: string): File {
  return new File(Paths.document, 'photos', fileName);
}

export function photoUri(fileName: string): string {
  return photoFile(fileName).uri;
}

export type PickResult = PickedPhoto | 'cancelled' | 'denied';

export async function pickPhoto(source: 'camera' | 'gallery'): Promise<PickResult> {
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return 'denied';
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return 'cancelled';
  return { uri: asset.uri, width: asset.width, height: asset.height };
}

export type SavePhotoInput = {
  picked: PickedPhoto;
  ownerType: PhotoOwnerType;
  ownerId: string;
  profileId: string;
};

export async function savePhoto({ picked, ownerType, ownerId, profileId }: SavePhotoInput) {
  const long = LONG_SIDE[ownerType];
  const landscape = picked.width >= picked.height;
  const context = ImageManipulator.manipulate(picked.uri);
  if (Math.max(picked.width, picked.height) > long) {
    context.resize(landscape ? { width: long } : { height: long });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: JPEG_QUALITY, format: SaveFormat.JPEG });

  const id = randomUUID();
  const fileName = `${id}.jpg`;
  const target = new File(photosDirectory(), fileName);
  await new File(saved.uri).move(target);

  addPhotoRow({
    id,
    ownerType,
    ownerId,
    profileId,
    fileName,
    byteSize: target.size,
    sha256: await target.digest('SHA-256'),
    width: saved.width,
    height: saved.height,
  });
}

export function deletePhoto(photo: Photo) {
  deletePhotoRow(photo.id);
  const file = new File(photosDirectory(), photo.fileName);
  if (file.exists) file.delete();
}

export type PdfResult = 'saved' | 'cancelled' | 'tooBig' | 'notPdf';

/** Picks a PDF, copies it into app storage and records it (size and sha256 for sync). */
export async function addPdf(input: {
  ownerType: PhotoOwnerType;
  ownerId: string;
  profileId: string;
}): Promise<PdfResult> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: 'application/pdf',
    copyToCacheDirectory: true,
  });
  const asset = picked.canceled ? undefined : picked.assets[0];
  if (!asset) return 'cancelled';
  const source = new File(asset.uri);
  try {
    const check = checkPdf(asset.name, asset.size ?? source.size, asset.mimeType);
    if (!check.ok) return check.reason;
    const id = randomUUID();
    const target = new File(photosDirectory(), storedFileName(id, 'application/pdf'));
    source.copySync(target);
    addPhotoRow({
      ...input,
      id,
      fileName: target.name,
      byteSize: target.size,
      sha256: await target.digest('SHA-256'),
      width: 0,
      height: 0,
      mimeType: 'application/pdf',
      displayName: check.displayName,
    });
    return 'saved';
  } finally {
    if (source.exists) source.delete();
  }
}

/** Opens a PDF in the phone's own viewer. False when no app can show it. */
export async function openPdf(fileName: string, title?: string | null): Promise<boolean> {
  const file = photoFile(fileName);
  try {
    await file.preview({ mimeType: 'application/pdf', title: title ?? undefined });
    return true;
  } catch {
    return false;
  }
}

export const isPdf = (photo: Pick<Photo, 'mimeType'>) => photo.mimeType === 'application/pdf';
