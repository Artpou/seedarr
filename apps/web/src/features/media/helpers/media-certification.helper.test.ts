import { describe, expect, it } from "vitest";

import {
  certificationCountry,
  formatStudios,
  pickMovieCertification,
  pickTvCertification,
} from "./media-certification.helper";

describe("certificationCountry", () => {
  it("keeps a country locale and maps language codes", () => {
    expect(certificationCountry("FR")).toBe("FR");
    expect(certificationCountry("fr")).toBe("FR");
    expect(certificationCountry("en-US")).toBe("US");
    expect(certificationCountry("en")).toBe("US");
  });
});

describe("pickMovieCertification", () => {
  const releaseDates = {
    results: [
      {
        iso_3166_1: "FR",
        release_dates: [
          { certification: "", type: 3 },
          { certification: "12", type: 4 },
        ],
      },
      {
        iso_3166_1: "US",
        release_dates: [
          { certification: "PG-13", type: 3 },
          { certification: "R", type: 4 },
        ],
      },
    ],
  };

  it("prefers the theatrical rating for the locale country", () => {
    expect(pickMovieCertification(releaseDates, "US")).toBe("PG-13");
  });

  it("falls back to another dated rating, then to the US rating", () => {
    expect(pickMovieCertification(releaseDates, "FR")).toBe("12");
    expect(
      pickMovieCertification(
        {
          results: [{ iso_3166_1: "US", release_dates: [{ certification: "PG-13", type: 3 }] }],
        },
        "FR",
      ),
    ).toBe("PG-13");
  });
});

describe("pickTvCertification", () => {
  const contentRatings = {
    results: [
      { iso_3166_1: "FR", rating: "16" },
      { iso_3166_1: "US", rating: "TV-MA" },
    ],
  };

  it("returns the locale country rating, then the US rating", () => {
    expect(pickTvCertification(contentRatings, "FR")).toBe("16");
    expect(pickTvCertification({ results: [{ iso_3166_1: "US", rating: "TV-MA" }] }, "FR")).toBe("TV-MA");
  });
});

describe("formatStudios", () => {
  it("joins studio names and skips blanks", () => {
    expect(formatStudios([{ name: "A24" }, { name: "  " }, { name: "Plan B" }])).toBe("A24, Plan B");
    expect(formatStudios([])).toBeUndefined();
  });
});
