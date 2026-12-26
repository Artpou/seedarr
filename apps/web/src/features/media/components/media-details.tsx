import { Trans } from "@lingui/react/macro";
import type { Movie, TV } from "@seedarr/sdk";

import { Flag } from "@/shared/components/flag";
import { Label } from "@/shared/ui/label";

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

function OriginalTitle({ title, lang }: { title?: string; lang?: string }) {
  if (!title) return null;
  return (
    <div className="space-y-1">
      <Label variant="secondary">
        <Trans>Original title</Trans>
      </Label>
      <dd className="flex items-center gap-2 font-semibold">
        {lang && <Flag lang={lang} className="shrink-0" />}
        {title}
      </dd>
    </div>
  );
}

export function MediaDetails({ data }: MediaDetailsProps) {
  if ("movie" in data) {
    const { movie } = data;
    return (
      <dl className="text-foreground space-y-4">
        <OriginalTitle title={movie.original_title} lang={movie.original_language} />
        {!!movie.status && (
          <div className="space-y-1">
            <Label variant="secondary">
              <Trans>Status</Trans>
            </Label>
            <dd className="font-semibold">{movie.status}</dd>
          </div>
        )}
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
            <dd className="font-semibold">{formatCurrency(movie.revenue)}</dd>
          </div>
        )}
      </dl>
    );
  }

  const { tv } = data;
  return (
    <dl className="space-y-4">
      <OriginalTitle title={tv.original_name} lang={tv.original_language} />
      {!!tv.status && (
        <div>
          <dt className="text-sm text-muted-foreground font-medium mb-1">
            <Trans>Status</Trans>
          </dt>
          <dd className="font-semibold">{tv.status}</dd>
        </div>
      )}
      {!!tv.networks && tv.networks.length > 0 && (
        <div>
          <dt className="text-sm text-muted-foreground font-medium mb-1">
            <Trans>Networks</Trans>
          </dt>
          <dd className="text-sm font-semibold">{tv.networks.map((n) => n.name).join(", ")}</dd>
        </div>
      )}
      {!!tv.created_by && tv.created_by.length > 0 && (
        <div>
          <dt className="text-sm text-muted-foreground font-medium mb-1">
            <Trans>Created by</Trans>
          </dt>
          <dd className="text-sm font-semibold">{tv.created_by.map((c) => c.name).join(", ")}</dd>
        </div>
      )}
    </dl>
  );
}
