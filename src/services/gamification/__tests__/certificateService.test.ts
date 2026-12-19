import { describe, it, expect, vi, beforeEach } from "vitest";
import { verifyCertificateByCode, fetchStudentCertificates, toCertificateView } from "../certificateService";
import { supabase } from "@/integrations/supabase/client";

vi.mock("@/integrations/supabase/client", () => {
  return {
    supabase: {
      from: vi.fn(),
      rpc: vi.fn(),
    },
  };
});

const publicCertificate = {
  verification_code: "ECLAT-7M4K-9Q2T",
  certificate_type: "league_champion",
  title: "Certificate of National League Championship",
  description: "For reaching Éclat Champion",
  issued_at: "2026-12-13T07:00:00.000Z",
  student_name: "Francis Okeke",
  school_name: null,
  academic_year: "2026 Academic Year",
};

describe("Certificate Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("verifies a code through the database lookup and returns what it answers", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({ data: { valid: true, certificate: publicCertificate }, error: null } as never);

    const result = await verifyCertificateByCode("  eclat 7m4k 9q2t ");

    expect(supabase.rpc).toHaveBeenCalledWith("verify_certificate", { p_code: "eclat 7m4k 9q2t" });
    expect(result.valid).toBe(true);
    expect(result.certificate).toEqual(publicCertificate);
  });

  it("reads the table for no code, since only the lookup is public", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({ data: { valid: true, certificate: publicCertificate }, error: null } as never);

    await verifyCertificateByCode("ECLAT-7M4K-9Q2T");

    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("returns invalid result when verification code is not found", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({ data: { valid: false }, error: null } as never);

    const result = await verifyCertificateByCode("ECLAT-ZZZZ-ZZZZ");
    expect(result.valid).toBe(false);
    expect(result.certificate).toBeUndefined();
    expect(result.error).toContain("Certificate not found");
  });

  it("asks for a code instead of calling the database when nothing is typed", async () => {
    const result = await verifyCertificateByCode("   ");
    expect(result.valid).toBe(false);
    expect(result.error).toContain("Please enter a verification code");
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("returns invalid result when the lookup itself fails", async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({ data: null, error: { message: "network" } } as never);

    const result = await verifyCertificateByCode("ECLAT-7M4K-9Q2T");
    expect(result.valid).toBe(false);
    expect(result.error).toContain("Unable to connect to verification registry");
  });

  it("fetches a student's own certificates, newest first", async () => {
    const orderMock = vi.fn().mockResolvedValue({ data: [publicCertificate], error: null });
    const eqMock = vi.fn().mockReturnValue({ order: orderMock });
    const selectMock = vi.fn().mockReturnValue({ eq: eqMock });
    vi.mocked(supabase.from).mockReturnValue({ select: selectMock } as never);

    const certs = await fetchStudentCertificates("student-1");

    expect(supabase.from).toHaveBeenCalledWith("student_certificates");
    expect(eqMock).toHaveBeenCalledWith("student_id", "student-1");
    expect(orderMock).toHaveBeenCalledWith("issued_at", { ascending: false });
    expect(certs).toHaveLength(1);
    expect(certs[0].verification_code).toBe("ECLAT-7M4K-9Q2T");
  });

  it("returns an empty list when the student's certificates cannot be read", async () => {
    const eqMock = vi.fn().mockReturnValue({ order: vi.fn().mockResolvedValue({ data: null, error: { message: "denied" } }) });
    const selectMock = vi.fn().mockReturnValue({ eq: eqMock });
    vi.mocked(supabase.from).mockReturnValue({ select: selectMock } as never);

    const certs = await fetchStudentCertificates("student-1");
    expect(certs).toEqual([]);
  });

  it("shows a student's own certificate as the certificate displays it", () => {
    const view = toCertificateView({
      id: "cert-1",
      student_id: "student-1",
      certificate_type: "league_champion",
      title: "Certificate of National League Championship",
      description: "For reaching Éclat Champion",
      verification_code: "ECLAT-7M4K-9Q2T",
      issued_at: "2026-12-13T07:00:00.000Z",
      metadata: { student_name: "Francis Okeke", academic_year: "2026 Academic Year", honors_rank: "Éclat Champion (Tier 8)" },
    });

    expect(view).toEqual({
      verification_code: "ECLAT-7M4K-9Q2T",
      title: "Certificate of National League Championship",
      description: "For reaching Éclat Champion",
      issued_at: "2026-12-13T07:00:00.000Z",
      student_name: "Francis Okeke",
      school_name: null,
      academic_year: "2026 Academic Year",
      honors_rank: "Éclat Champion (Tier 8)",
    });
  });
});
