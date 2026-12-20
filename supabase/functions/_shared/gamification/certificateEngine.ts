/**
 * Certificate Engine
 * Decides which distinction certificates a finished session earns.
 *
 * One rule so far: a student who stands in Éclat Champion (Tier 8), the top of
 * the eight leagues. The other two the browser once awarded, double subject
 * mastery and the order of the platform legend, wait for a definition of
 * "mastery" and of "legend" that the code does not hold.
 *
 * Pure: it reads nothing and writes nothing. complete-quiz-session calls
 * issue_certificate, with the service role, for what it returns.
 */

export type CertificateType = "league_champion" | "mythic_achievement" | "mastery_distinction";

export interface CertificateToAward {
  certificateType: CertificateType;
  title: string;
  description: string;
  /** What the certificate calls its holder, printed on it. */
  honorsRank: string;
}

export interface CertificateContextData {
  /** The student's league tier when the session ends, from 1 to 8. */
  leagueTier: number;
}

/** Tier 8 in LEAGUE_TIERS (the client's leagueEngine). */
export const CHAMPION_TIER = 8;

export const CHAMPIONSHIP_CERTIFICATE: CertificateToAward = {
  certificateType: "league_champion",
  title: "Certificate of National League Championship",
  description:
    "For demonstrating premier competitive academic mastery and ascending to Éclat Champion (Tier 8), the highest collegiate ranking in the federation.",
  honorsRank: "Éclat Champion (Tier 8)",
};

/**
 * Returns the certificates the context earns.
 *
 * Whether the student already holds one is not decided here: issue_certificate
 * keeps the first certificate per student and title and answers with its id.
 */
export function evaluateCertificatesToAward(
  context: CertificateContextData
): CertificateToAward[] {
  const awarded: CertificateToAward[] = [];

  if (Number.isFinite(context.leagueTier) && context.leagueTier >= CHAMPION_TIER) {
    awarded.push(CHAMPIONSHIP_CERTIFICATE);
  }

  return awarded;
}
