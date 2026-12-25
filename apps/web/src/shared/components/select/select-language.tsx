import type { ReactNode } from "react";

import { Trans } from "@lingui/react/macro";
import { GlobeIcon } from "@phosphor-icons/react";

import { cn } from "@/lib/utils";
import { Flag } from "@/shared/components/flag";
import { Select } from "@/shared/components/select/select";
import { getLanguageName } from "@/shared/helpers/lang.helper";

interface LanguageLabelProps {
  lang: string;
  className?: string;
  flagClassName?: string;
  /** Extra content after the name. */
  children?: ReactNode;
}

/** How a language reads everywhere: flag + native name. */
export function LanguageLabel({ lang, className, flagClassName, children }: LanguageLabelProps) {
  const isMulti = lang.toLowerCase() === "multi";
  return (
    <span className={cn("flex items-center gap-2", className)}>
      {isMulti ? (
        <GlobeIcon className={cn("size-4 shrink-0", flagClassName)} />
      ) : (
        <Flag lang={lang} className={cn("shrink-0", flagClassName)} />
      )}
      <span className="min-w-0 flex-1 truncate">{isMulti ? "Multi" : getLanguageName(lang)}</span>
      {children}
    </span>
  );
}

const NO_LANGUAGE = "all";

interface SelectLanguageProps {
  /** `null` is the "no language" choice. */
  value: string | null;
  onValueChange: (value: string | null) => void;
  languages: readonly string[];
  /** Label of the "no language" choice, "All languages" by default. Pass `false` to remove it. */
  noneLabel?: ReactNode | false;
  renderSuffix?: (lang: string) => ReactNode;
  triggerClassName?: string;
}

export function SelectLanguage({
  value,
  onValueChange,
  languages,
  noneLabel,
  renderSuffix,
  triggerClassName,
}: SelectLanguageProps) {
  const options = languages.map((lang) => ({
    value: lang,
    searchText: `${getLanguageName(lang)} ${lang}`,
    label: (
      <LanguageLabel lang={lang} className="w-full min-w-0">
        {renderSuffix?.(lang)}
      </LanguageLabel>
    ),
  }));
  const none = { value: NO_LANGUAGE, searchText: NO_LANGUAGE, label: noneLabel ?? <Trans>All languages</Trans> };

  return (
    <Select
      value={value ?? NO_LANGUAGE}
      onValueChange={(next) => onValueChange(next === NO_LANGUAGE ? null : next)}
      options={noneLabel === false ? options : [none, ...options]}
      triggerClassName={triggerClassName}
    />
  );
}
