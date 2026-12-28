import { Directory, File, Paths, UploadType } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { Asset, requestPermissionsAsync } from "expo-media-library";
import { Platform } from "react-native";
import { ApiError } from "@/lib/api/errors";
import type { Files } from "./queue";
import { typeOf } from "./rules";

/** The picker puts copies here, and a download is here until the phone has it. */
const PICKED = () => new Directory(Paths.cache, "ImagePicker");
const SAVING = () => new Directory(Paths.cache, "photos-saving");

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

/** One picture, or none if the person went back. */
export const choosePhoto = async () => uris(await ImagePicker.launchImageLibraryAsync(OPTIONS));

/** Undefined if the camera may not be used. */
export async function takePhoto(): Promise<string[] | undefined> {
  if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) return undefined;
  return uris(await ImagePicker.launchCameraAsync(OPTIONS));
}

function clear(folder: Directory): void {
  try {
    if (folder.exists) folder.delete();
  } catch {
    // The phone clears its cache itself when it needs space.
  }
}

/** What the phone kept while it closed this app's window behind the camera. Otherwise removes copies that an earlier crash left. */
export async function recoverPhotos(): Promise<string[]> {
  const pending = await ImagePicker.getPendingResultAsync().catch(() => null);
  if (pending && "assets" in pending && pending.assets) return uris(pending);
  clear(PICKED());
  return [];
}

const ANDROID_11 = 30;

/** Puts a photo into the phone's pictures. False if the person did not choose a folder. The app never reads other pictures. */
export async function savePhoto(url: string, name: string, type: string, bytes: number): Promise<boolean> {
  // The copy and the picture itself exist side by side for a moment.
  if (Paths.availableDiskSpace < 2 * bytes) throw new ApiError(400, "PHONE_FULL", "No space on this phone");
  clear(SAVING());
  try {
    const folder = SAVING();
    folder.create({ intermediates: true, idempotent: true });
    const copy = new File(folder, name);
    try {
      await File.downloadFileAsync(url, copy);
    } catch {
      throw new ApiError(0, "DOWNLOAD_FAILED", "The download did not finish"); // Not the error itself: its text could contain the address.
    }
    return await keep(copy, name, type);
  } finally {
    clear(SAVING());
  }
}

async function keep(copy: File, name: string, type: string): Promise<boolean> {
  try {
    if (Platform.OS === "android" && Number(Platform.Version) < ANDROID_11) return await keepInFolder(copy, name, type);
    // Android 11 and later let every app add pictures. iOS asks for adding only.
    if (Platform.OS === "ios" && !(await requestPermissionsAsync(true)).granted) throw new Error("not allowed");
    await Asset.create(copy.uri);
    return true;
  } catch {
    throw new ApiError(400, "NOT_SAVED", "The phone did not take the picture");
  }
}

/** Older phones would need a permission for all files, which this app does not have. The person chooses a folder instead. */
async function keepInFolder(copy: File, name: string, type: string): Promise<boolean> {
  const folder = await Directory.pickDirectoryAsync().catch(() => undefined);
  if (!folder) return false;
  await folder.createFile(name, type).write(await copy.bytes());
  return true;
}
