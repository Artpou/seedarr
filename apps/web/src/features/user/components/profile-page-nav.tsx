import { Trans, useLingui } from "@lingui/react/macro";
import { SquaresFourIcon } from "@phosphor-icons/react";
import { useLocation, useNavigate } from "@tanstack/react-router";

import { ResponsiveTabs } from "@/shared/components/responsive-tabs";

import { PROFILE_SECTIONS } from "@/features/user/profile-sections";

type ProfilePageNavProps = {
  userId: string;
  className?: string;
};

export function ProfilePageNav({ userId, className }: ProfilePageNavProps) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const location = useLocation();
  const sections = Object.values(PROFILE_SECTIONS);
  const active = sections.find((section) => location.pathname.startsWith(`/user/${userId}/${section.id}`));

  return (
    <ResponsiveTabs
      className={className}
      value={active?.id ?? "overview"}
      onValueChange={(value) => {
        const to = sections.find((section) => section.id === value)?.to ?? "/user/$id";
        void navigate({ to, params: { id: userId }, search: location.search, resetScroll: false });
      }}
      options={[
        { value: "overview", label: <Trans>Overview</Trans>, icon: SquaresFourIcon },
        ...sections.map((section) => ({ value: section.id, label: t(section.title), icon: section.icon })),
      ]}
    />
  );
}
