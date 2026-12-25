import { createFileRoute } from "@tanstack/react-router";

import { UserListView } from "@/features/user/components/user-list-view";
import { PROFILE_SECTIONS } from "@/features/user/profile-sections";
import { validateProfileSearch } from "@/routes/helpers/profile-route.helper";

export const Route = createFileRoute("/_app/user/$id/top-rated")({
  validateSearch: validateProfileSearch,
  component: UserTopRatedRoute,
});

function UserTopRatedRoute() {
  const { id } = Route.useParams();
  const search = Route.useSearch();
  return <UserListView userId={id} section={PROFILE_SECTIONS.topRated} search={search} />;
}
