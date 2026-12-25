import { Trans } from "@lingui/react/macro";

import { SelectLanguage } from "@/shared/components/select/select-language";
import { TMDB_ORIGINAL_LANGUAGE_CODES } from "@/shared/helpers/tmdb-original-language.helper";

interface SelectDiscoverCarouselLanguageProps {
  value: string | null;
  onValueChange: (code: string | null) => void;
  triggerClassName?: string;
}

export function SelectDiscoverCarouselLanguage({
  value,
  onValueChange,
  triggerClassName,
}: SelectDiscoverCarouselLanguageProps) {
  return (
    <SelectLanguage
      value={value}
      onValueChange={onValueChange}
      languages={TMDB_ORIGINAL_LANGUAGE_CODES}
      noneLabel={<Trans>None</Trans>}
      triggerClassName={triggerClassName}
    />
  );
}
