const THEATRICAL_RELEASE = 3;

export interface MovieReleaseDates {
  results?: Array<{
    iso_3166_1: string;
    release_dates?: Array<{ certification?: string; type?: number }>;
  }>;
}

export interface TvContentRatings {
  results?: Array<{
    iso_3166_1: string;
    rating?: string;
  }>;
}

/** Lingui locale is a country code (`FR`); tests may still pass `en` / `fr`. */
export function certificationCountry(locale: string): string {
  const value = locale.trim();
  if (/^[A-Za-z]{2}$/.test(value) && value === value.toUpperCase()) return value;
  if (value.toLowerCase().startsWith("fr")) return "FR";
  const region = value.split("-")[1];
  if (region && /^[A-Za-z]{2}$/.test(region)) return region.toUpperCase();
  return "US";
}

function movieCertificationForCountry(
  releaseDates: MovieReleaseDates | undefined,
  country: string,
): string | undefined {
  const dates = releaseDates?.results?.find((entry) => entry.iso_3166_1 === country)?.release_dates ?? [];
  const theatrical = dates.find((entry) => entry.type === THEATRICAL_RELEASE && entry.certification?.trim());
  if (theatrical?.certification) return theatrical.certification.trim();
  return dates.find((entry) => entry.certification?.trim())?.certification?.trim();
}

export function pickMovieCertification(
  releaseDates: MovieReleaseDates | undefined,
  locale: string,
): string | undefined {
  const country = certificationCountry(locale);
  return (
    movieCertificationForCountry(releaseDates, country) ??
    (country === "US" ? undefined : movieCertificationForCountry(releaseDates, "US"))
  );
}

function tvCertificationForCountry(contentRatings: TvContentRatings | undefined, country: string): string | undefined {
  return contentRatings?.results?.find((entry) => entry.iso_3166_1 === country)?.rating?.trim() || undefined;
}

export function pickTvCertification(contentRatings: TvContentRatings | undefined, locale: string): string | undefined {
  const country = certificationCountry(locale);
  return (
    tvCertificationForCountry(contentRatings, country) ??
    (country === "US" ? undefined : tvCertificationForCountry(contentRatings, "US"))
  );
}

export function formatStudios(companies?: Array<{ name: string }> | null): string | undefined {
  const names = companies?.map((company) => company.name.trim()).filter(Boolean) ?? [];
  return names.length > 0 ? names.join(", ") : undefined;
}
