import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import type { PhotoOwnerType } from '@/domain/constants';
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
