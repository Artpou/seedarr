import type { ReactNode } from "react";

import { Trans, useLingui } from "@lingui/react/macro";
import type { Movie, TV } from "@seedarr/sdk";

import { Label } from "@/shared/ui/label";

import { formatRevenueMultiplier } from "@/features/media/helpers/media.helper";
import {
  formatStudios,
  pickMovieCertification,
  pickTvCertification,
} from "@/features/media/helpers/media-certification.helper";

interface MediaDetailsProps {
  data: Movie | TV;
}

const formatCurrency = (amount?: number) => {
  if (!amount) return "N/A";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
  }).format(amount);
};

function DetailRow({ label, value }: { label: ReactNode; value?: string }) {
  if (!value) return null;
  return (
    <div className="space-y-1">
      <Label variant="secondary">{label}</Label>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}

export function MediaDetails({ data }: MediaDetailsProps) {
  const { i18n } = useLingui();

  if ("movie" in data) {
    const { movie } = data;
    const revenueMultiplier = formatRevenueMultiplier(movie.revenue, movie.budget, i18n.locale);
    return (
      <dl className="text-foreground space-y-4">
        <DetailRow
          label={<Trans>Classification</Trans>}
          value={pickMovieCertification(movie.release_dates, i18n.locale)}
        />
        <DetailRow label={<Trans>Studios</Trans>} value={formatStudios(movie.production_companies)} />
        {!!movie.budget && movie.budget > 0 && (
          <div className="space-y-1">
            <Label variant="secondary">
              <Trans>Budget</Trans>
            </Label>
            <dd className="font-semibold">{formatCurrency(movie.budget)}</dd>
          </div>
        )}
        {!!movie.revenue && movie.revenue > 0 && (
          <div className="space-y-1">
            <Label variant="secondary">
              <Trans>Revenue</Trans>
            </Label>
            <dd className="font-semibold">
              {formatCurrency(movie.revenue)}
              {revenueMultiplier ? <span className="text-muted-foreground"> ({revenueMultiplier})</span> : null}
            </dd>
          </div>
        )}
      </dl>
    );
  }

  const { tv } = data;
  return (
    <dl className="space-y-4">
      <DetailRow label={<Trans>Classification</Trans>} value={pickTvCertification(tv.content_ratings, i18n.locale)} />
      <DetailRow label={<Trans>Studios</Trans>} value={formatStudios(tv.production_companies)} />
      {!!tv.networks && tv.networks.length > 0 && (
        <div className="space-y-1">
          <Label variant="secondary">
            <Trans>Networks</Trans>
          </Label>
          <dd className="font-semibold">{tv.networks.map((n) => n.name).join(", ")}</dd>
        </div>
      )}
      {!!tv.created_by && tv.created_by.length > 0 && (
        <div className="space-y-1">
          <Label variant="secondary">
            <Trans>Created by</Trans>
          </Label>
          <dd className="font-semibold">{tv.created_by.map((c) => c.name).join(", ")}</dd>
        </div>
      )}
    </dl>
  );
}
