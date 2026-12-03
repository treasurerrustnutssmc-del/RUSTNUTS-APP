import { File } from 'expo-file-system';
import { createGalleryDuplicateNativeReader } from './galleryDuplicateNativeReader';

export const readGalleryDuplicateFingerprint = createGalleryDuplicateNativeReader(uri => new File(uri));
