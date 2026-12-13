import { supabase } from "@/integrations/supabase/client";

export type CertificateType = "league_champion" | "mythic_achievement" | "mastery_distinction";

/** A certificate row, as the student who holds it, their parents and an admin read it. */
export interface StudentCertificate {
  id: string;
  student_id: string;
  certificate_type: CertificateType;
  title: string;
  description: string;
  verification_code: string;
  issued_at: string;
  metadata: {
    student_name?: string;
    student_level?: number;
    badge_id?: string;
    achievement_detail?: string;
    school_name?: string;
    academic_year?: string;
    honors_rank?: string;
  };
}

/** What a certificate shows. */
export interface CertificateView {
  verification_code: string;
  title: string;
  description: string;
  issued_at: string;
  student_name: string | null;
  school_name: string | null;
  academic_year: string | null;
  honors_rank?: string | null;
}

/** The public lookup's answer: what the certificate shows, and nothing else. */
export interface PublicCertificate extends CertificateView {
  certificate_type: string;
}

/**
 * The database makes every certificate and its code, and only the service role can
 * write one. So a browser only ever reads them: the public lookup below, or the
 * student's own list.
 */

/**
 * Public verification: looks a code up through verify_certificate.
 * Case, spaces and dashes do not count.
 */
export async function verifyCertificateByCode(verificationCode: string): Promise<{
  valid: boolean;
  certificate?: PublicCertificate;
  error?: string;
}> {
  try {
    const cleanCode = verificationCode.trim();
    if (!cleanCode) {
      return { valid: false, error: "Please enter a verification code." };
    }

    const { data, error } = await supabase.rpc("verify_certificate", { p_code: cleanCode });

    if (error) {
      console.error("Error verifying certificate:", error.message);
      return { valid: false, error: "Unable to connect to verification registry." };
    }

    const result = data as unknown as { valid: boolean; certificate?: PublicCertificate } | null;
    if (!result?.valid || !result.certificate) {
      return { valid: false, error: "Certificate not found or verification code is invalid." };
    }

    return { valid: true, certificate: result.certificate };
  } catch (err) {
    console.error("Error verifying certificate:", err);
    return { valid: false, error: "Unable to connect to verification registry." };
  }
}

/**
 * Fetches all certificates awarded to a student
 */
export async function fetchStudentCertificates(studentId: string): Promise<StudentCertificate[]> {
  try {
    const { data, error } = await supabase.from("student_certificates")
      .select("*")
      .eq("student_id", studentId)
      .order("issued_at", { ascending: false });

    if (error) throw error;
    return (data || []) as StudentCertificate[];
  } catch (err) {
    console.error("Error fetching student certificates:", err);
    return [];
  }
}

/** A student's own row, as the certificate shows it. */
export function toCertificateView(cert: StudentCertificate): CertificateView {
  return {
    verification_code: cert.verification_code,
    title: cert.title,
    description: cert.description,
    issued_at: cert.issued_at,
    student_name: cert.metadata?.student_name ?? null,
    school_name: cert.metadata?.school_name ?? null,
    academic_year: cert.metadata?.academic_year ?? null,
    honors_rank: cert.metadata?.honors_rank ?? null,
  };
}
