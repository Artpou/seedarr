import { msg } from "@lingui/core/macro";
import type { SubtitleLanguageCode } from "@seedarr/contracts";

export const SUBTITLE_LANGUAGE_LABELS: Record<SubtitleLanguageCode, ReturnType<typeof msg>> = {
  EN: msg`English`,
  FR: msg`French`,
  ES: msg`Spanish`,
  DE: msg`German`,
  IT: msg`Italian`,
  PT: msg`Portuguese`,
  NL: msg`Dutch`,
  PL: msg`Polish`,
  RU: msg`Russian`,
  JA: msg`Japanese`,
  KO: msg`Korean`,
};
