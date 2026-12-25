import { Trans } from "@lingui/react/macro";
import { SparkleIcon } from "@phosphor-icons/react";
import type { Media } from "@seedarr/sdk";

import { MediaCarousel } from "@/features/media/components/carousel/media-carousel";

interface TvRelatedProps {
  recommendedTV: Media[];
}

export function TvRelated({ recommendedTV }: TvRelatedProps) {
  if (recommendedTV.length === 0) return null;

  return <MediaCarousel titleIcon={SparkleIcon} title={<Trans>Recommended</Trans>} data={recommendedTV} />;
}
