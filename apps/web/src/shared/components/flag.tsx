import { useEffect, useState } from "react";

import { GlobeIcon } from "@phosphor-icons/react";

import { cn } from "@/lib/utils";
import { getCountryFlagUrl, getFlagUrl } from "@/shared/helpers/lang.helper";

interface FlagProps {
  lang?: string;
  country?: string;
  className?: string;
}

export function Flag({ lang, country, className }: FlagProps) {
  const [error, setError] = useState(false);
  const code = country ?? lang ?? "";
  const src = country ? getCountryFlagUrl(country.toLowerCase()) : getFlagUrl(lang);

  // biome-ignore lint/correctness/useExhaustiveDependencies: we don't want to re-run this effect when the lang changes
  useEffect(() => {
    setError(false);
  }, [code]);

  if (error) return <GlobeIcon className={cn("size-4", className)} />;

  return <img src={src} alt={code} className={cn("size-4", className)} onError={() => setError(true)} />;
}
