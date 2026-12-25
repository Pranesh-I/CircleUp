import { Directory, File, Paths, UploadType } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import type { Files } from "./queue";
import { typeOf } from "./rules";

/** The picker puts copies here. */
const PICKED = () => new Directory(Paths.cache, "ImagePicker");

export const files: Files = {
  async inspect(uri) {
    const file = new File(uri);
    const handle = file.open();
    try {
      return { size: file.size, type: typeOf(await handle.readBytes(12)) };
    } finally {
      handle.close();
    }
  },
  sha256: async (uri) => (await new File(uri).digest("SHA-256")).toLowerCase(),
  // By the phone itself, not by our API client: exactly the signed headers, and never our access token.
  put: async (uri, { url, headers }, signal, onProgress) => (await new File(uri).upload(url, {
    httpMethod: "PUT", uploadType: UploadType.BINARY_CONTENT, headers, signal, sessionType: "foreground",
    onProgress: ({ bytesSent, totalBytes }) => { if (totalBytes > 0) onProgress(bytesSent / totalBytes); },
  })).status,
  remove(uri) {
    if (!uri.startsWith(Paths.cache.uri)) return; // Never the person's own picture.
    try {
      new File(uri).delete();
    } catch {
      // Gone already.
    }
  },
};

const OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: "images", quality: 1, exif: false, // At this quality the phone copies the file and does not compress it again.
  preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
};
const uris = (result: ImagePicker.ImagePickerResult) => (result.assets ?? []).map((asset) => asset.uri);

/** The system's own picker: it needs no permission, and the app sees only what was chosen. */
export const choosePhotos = async () => uris(await ImagePicker.launchImageLibraryAsync({ ...OPTIONS, allowsMultipleSelection: true, orderedSelection: true }));

/** Undefined if the camera may not be used. */
export async function takePhoto(): Promise<string[] | undefined> {
  if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) return undefined;
  return uris(await ImagePicker.launchCameraAsync(OPTIONS));
}

/** What the phone kept while it closed this app's window behind the camera. Otherwise removes copies that an earlier crash left. */
export async function recoverPhotos(): Promise<string[]> {
  const pending = await ImagePicker.getPendingResultAsync().catch(() => null);
  if (pending && "assets" in pending && pending.assets) return uris(pending);
  try {
    const left = PICKED();
    if (left.exists) left.delete();
  } catch {
    // The phone clears this folder itself when it needs space.
  }
  return [];
}
