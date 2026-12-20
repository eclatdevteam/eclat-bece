import { describe, it, expect } from "vitest";
import {
  CHAMPIONSHIP_CERTIFICATE,
  CHAMPION_TIER,
  evaluateCertificatesToAward,
} from "../certificateEngine";

describe("Certificate engine: what a finished session earns", () => {
  it("gives a student in Éclat Champion (Tier 8) the championship certificate", () => {
    expect(evaluateCertificatesToAward({ leagueTier: 8 })).toEqual([CHAMPIONSHIP_CERTIFICATE]);
  });

  it("gives nothing below Tier 8", () => {
    for (let tier = 1; tier < CHAMPION_TIER; tier++) {
      expect(evaluateCertificatesToAward({ leagueTier: tier })).toEqual([]);
    }
  });

  it("gives nothing for a tier it cannot read", () => {
    expect(evaluateCertificatesToAward({ leagueTier: NaN })).toEqual([]);
    expect(evaluateCertificatesToAward({ leagueTier: 0 })).toEqual([]);
    expect(evaluateCertificatesToAward({ leagueTier: -1 })).toEqual([]);
    expect(evaluateCertificatesToAward({ leagueTier: undefined as unknown as number })).toEqual([]);
  });

  it("names the certificate as the student's list and the public lookup show it", () => {
    // The student's page tells of "League Tier 8 (Éclat Champion)" certificates;
    // the type is one of the three the client knows (certificateService).
    expect(CHAMPIONSHIP_CERTIFICATE.certificateType).toBe("league_champion");
    expect(CHAMPIONSHIP_CERTIFICATE.title).toBe("Certificate of National League Championship");
    expect(CHAMPIONSHIP_CERTIFICATE.description).toContain("Éclat Champion (Tier 8)");
    expect(CHAMPIONSHIP_CERTIFICATE.honorsRank).toBe("Éclat Champion (Tier 8)");
  });

  it("returns a fresh list each time", () => {
    const first = evaluateCertificatesToAward({ leagueTier: 8 });
    first.length = 0;
    expect(evaluateCertificatesToAward({ leagueTier: 8 })).toHaveLength(1);
  });
});
