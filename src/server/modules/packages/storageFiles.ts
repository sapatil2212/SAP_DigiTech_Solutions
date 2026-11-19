import { resolve, sep } from "path";
import { getStorageDir } from "../../storageManager";

/**
 * Resolves a relative stored file name against CODE_STORAGE_PATH.
 * Returns null for anything that is not a plain file name inside the storage directory
 * (separators, "..", NUL, absolute paths), so DB values can never escape the directory.
 */
export function resolveStoragePath(storageFileName: string): string | null {
  if (!storageFileName || storageFileName === "." || storageFileName === "..") return null;
  if (/[\\/\0]/.test(storageFileName)) return null;
  const dir = resolve(getStorageDir());
  const full = resolve(dir, storageFileName);
  return full.startsWith(dir + sep) ? full : null;
}

/** Keeps only characters that are safe in a file name. */
export function sanitizeFileNamePart(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "_");
}
