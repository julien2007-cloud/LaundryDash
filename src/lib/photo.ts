import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import { readable, supabase } from './supabase';

export type Photo = { uri: string; mimeType: string };
export type Upload = Photo & { name: string };
type Bucket = 'student-ids' | 'scale-photos' | 'laundry-photos' | 'laundry-documents' | 'rider-photos' | 'rider-documents' | 'problem-photos';
export type PrivateBucket = Exclude<Bucket, 'laundry-photos'>;

const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'application/pdf': 'pdf' };
const MAX_BYTES = 10 * 1024 * 1024; // the same limit as the storage buckets
const asPhoto = (a: ImagePicker.ImagePickerAsset): Photo => ({ uri: a.uri, mimeType: a.mimeType === 'image/png' ? 'image/png' : 'image/jpeg' });

/** Opens the camera. Returns null if the person closes it. */
export async function takePhoto(selfie = false): Promise<Photo | null> {
  const { granted } = await ImagePicker.requestCameraPermissionsAsync();
  if (!granted) throw new Error('Allow the camera for Laundry Express in your phone settings');
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.4, cameraType: selfie ? ImagePicker.CameraType.front : ImagePicker.CameraType.back });
  if (result.canceled) return null;
  return asPhoto(result.assets[0]);
}

/** Opens the phone's photos. Returns an empty list if the person closes it. */
export async function choosePhotos(most: number): Promise<Photo[]> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'], quality: 0.5, allowsMultipleSelection: most > 1, selectionLimit: most,
    // iPhones keep photos as HEIC, which we can't store or show everywhere. This asks for a JPG.
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  return result.canceled ? [] : result.assets.slice(0, most).map(asPhoto);
}

/** Opens the phone's files for a PDF or a picture. Returns null if the person closes it. */
export async function chooseFile(): Promise<Upload | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: Object.keys(TYPES), copyToCacheDirectory: true });
  if (result.canceled) return null;
  const { uri, name, mimeType = '' } = result.assets[0];
  if (!TYPES[mimeType]) throw new Error('Choose a PDF, a JPG or a PNG file');
  return { uri, name, mimeType };
}

/** The file's bytes. fetch() can't open a phone file whose folder has a % in it, as in Expo Go, and answers with the text "File not found". */
const read = async (uri: string) => (Platform.OS === 'web' ? new Uint8Array(await (await fetch(uri)).arrayBuffer()) : new File(uri).bytes());

/** What the file really is, from its first bytes. */
export function kindOf(b: Uint8Array) {
  const starts = (...first: number[]) => first.every((x, i) => b[i] === x);
  return starts(0xff, 0xd8, 0xff) ? 'image/jpeg' : starts(0x89, 0x50, 0x4e, 0x47) ? 'image/png' : starts(0x25, 0x50, 0x44, 0x46) ? 'application/pdf' : null;
}

export async function uploadPhoto(bucket: Bucket, folder: string, name: string, photo: Photo) {
  const body = await read(photo.uri);
  if (body.byteLength > MAX_BYTES) throw new Error('That file is larger than 10 MB. Choose a smaller one');
  const contentType = kindOf(body);
  if (!contentType) throw new Error('We could not read that file. Choose another photo, or a PDF');
  const path = `${folder}/${name}-${Date.now()}.${TYPES[contentType]}`;
  const { error } = await supabase.storage.from(bucket).upload(path, body, { contentType });
  if (error) throw new Error(readable(error.message));
  return path;
}

/** Building photos are public, so they open without a signed link. */
export const laundryPhoto = (path: string) => supabase.storage.from('laundry-photos').getPublicUrl(path).data.publicUrl;
