// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StudentProfileSettings } from "../StudentProfileSettings";
import { AVATAR_ACCEPT, AVATAR_MAX_BYTES } from "@/utils/avatarUpload";

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u-1" } }) }));

// The seams the upload goes through, created before the mocks that use them.
const { toast, upload } = vi.hoisted(() => ({
  toast: { error: vi.fn(), success: vi.fn() },
  upload: vi.fn(),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: { display_name: "Ada", email: "ada@example.com", avatar_url: null },
            error: null,
          }),
        }),
      }),
      update: () => ({ eq: async () => ({ error: null }) }),
    }),
    storage: {
      from: () => ({
        upload,
        remove: async () => ({ error: null }),
        getPublicUrl: () => ({ data: { publicUrl: "https://example.test/a.png" } }),
      }),
    },
  },
}));

const image = (type: string, bytes: number, name: string) =>
  new File([new Uint8Array(bytes)], name, { type });
const picker = () => document.getElementById("avatar-upload")!;

describe("StudentProfileSettings avatar upload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    upload.mockResolvedValue({ error: null });
    render(<StudentProfileSettings open onOpenChange={() => {}} />);
  });

  it("offers only the four image types the avatars bucket takes", () => {
    expect(picker()).toHaveAttribute("accept", AVATAR_ACCEPT);
  });

  it("refuses a file over 2 MB before anything is sent", async () => {
    await userEvent.upload(picker(), image("image/png", AVATAR_MAX_BYTES + 1, "big.png"));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("File size must be under 2MB"));
    expect(upload).not.toHaveBeenCalled();
  });

  // The test tool behaves as a browser does: a file the picker's accept list does not
  // name never reaches the page.
  it("lets the picker drop a type the bucket refuses", async () => {
    await userEvent.upload(picker(), image("image/svg+xml", 1024, "drawing.svg"));

    expect(upload).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("and refuses such a file itself if one reaches it, say with a wrong type", async () => {
    await userEvent.upload(picker(), image("image/svg+xml", 1024, "drawing.svg"), {
      applyAccept: false,
    });

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("File must be a JPG, PNG, WebP or GIF image")
    );
    expect(upload).not.toHaveBeenCalled();
  });

  it("sends a WebP under 2 MB to the child's own folder", async () => {
    const file = image("image/webp", 2048, "me.webp");
    await userEvent.upload(picker(), file);

    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    expect(upload.mock.calls[0][0]).toMatch(/^u-1\/\d+\.webp$/);
    expect(upload.mock.calls[0][1]).toBe(file);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Avatar updated successfully"));
  });
});
