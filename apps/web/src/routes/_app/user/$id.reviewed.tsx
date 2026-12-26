import { createFileRoute } from "@tanstack/react-router";

import { UserListView } from "@/features/user/components/user-list-view";
import { PROFILE_SECTIONS } from "@/features/user/profile-sections";
import { validateProfileSearch } from "@/routes/helpers/profile-route.helper";

export const Route = createFileRoute("/_app/user/$id/reviewed")({
  validateSearch: validateProfileSearch,
  component: UserReviewedRoute,
});

function UserReviewedRoute() {
  const { id } = Route.useParams();
  const search = Route.useSearch();
  return <UserListView userId={id} section={PROFILE_SECTIONS.recentlyReviewed} search={search} />;
}
