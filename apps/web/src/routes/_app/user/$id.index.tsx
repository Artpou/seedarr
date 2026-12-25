import { createFileRoute } from "@tanstack/react-router";

import { mediaQueries } from "@/features/media/hooks/media.queries";
import { requestQueries } from "@/features/request/hooks/request.queries";
import { userQueries } from "@/features/user/hooks/user.queries";
import { PROFILE_CAROUSEL_LIMIT, PROFILE_SECTIONS } from "@/features/user/profile-sections";
import { UserProfileView } from "@/features/user/user-profile-view";
import { validateProfileSearch } from "@/routes/helpers/profile-route.helper";

export const Route = createFileRoute("/_app/user/$id/")({
  validateSearch: validateProfileSearch,
  loader: ({ context, params }) => {
    const prefetch: Promise<unknown>[] = [
      context.queryClient.ensureQueryData(userQueries.details(params.id)),
      context.queryClient.ensureQueryData(userQueries.stats(params.id)),
      ...Object.values(PROFILE_SECTIONS).map((section) =>
        context.queryClient.ensureInfiniteQueryData(
          mediaQueries.list({ ...section.query, userId: params.id, limit: PROFILE_CAROUSEL_LIMIT }),
        ),
      ),
    ];

    if (context.user?.id === params.id) {
      prefetch.push(context.queryClient.ensureQueryData(requestQueries.mine()));
    }

    return Promise.all(prefetch);
  },
  component: UserProfileRoute,
});

function UserProfileRoute() {
  const { id } = Route.useParams();
  const search = Route.useSearch();
  return <UserProfileView userId={id} search={search} />;
}
