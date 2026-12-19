// What the avatars bucket accepts (migration 20261213081822): 2 MB, and four image
// types. The same limits are checked here first, so a user hears why before anything
// is sent, instead of a refusal from the server after the upload.
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;

/** For the file picker's `accept`. */
export const AVATAR_ACCEPT = AVATAR_TYPES.join(",");

/** Why a file cannot become an avatar, or null when it can. */
export function avatarRejection(file: Pick<File, "size" | "type">): string | null {
  if (file.size > AVATAR_MAX_BYTES) return "File size must be under 2MB";
  if (!AVATAR_TYPES.some((type) => type === file.type)) {
    return "File must be a JPG, PNG, WebP or GIF image";
  }
  return null;
}
