import { describe, it, expect } from "vitest";
import { AVATAR_ACCEPT, AVATAR_MAX_BYTES, avatarRejection } from "../avatarUpload";

const file = (type: string, size: number) => ({ type, size });

describe("avatar upload limits", () => {
  it("are the avatars bucket's: 2 MB and four image types", () => {
    expect(AVATAR_MAX_BYTES).toBe(2 * 1024 * 1024);
    expect(AVATAR_ACCEPT).toBe("image/jpeg,image/png,image/webp,image/gif");
  });

  it("accept a JPEG, a PNG, a WebP and a GIF at or under 2 MB", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp", "image/gif"]) {
      expect(avatarRejection(file(type, AVATAR_MAX_BYTES))).toBeNull();
    }
  });

  it("refuse a file over 2 MB, whatever its type", () => {
    expect(avatarRejection(file("image/png", AVATAR_MAX_BYTES + 1))).toBe("File size must be under 2MB");
  });

  it("refuse other image types, and anything that is not an image", () => {
    for (const type of ["image/svg+xml", "image/bmp", "image/avif", "text/plain", ""]) {
      expect(avatarRejection(file(type, 1024))).toBe("File must be a JPG, PNG, WebP or GIF image");
    }
  });
});
