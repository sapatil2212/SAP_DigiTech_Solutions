import { createFileRoute } from "@tanstack/react-router";
import { ProfilePage } from "@/components/employee/ProfilePage";

export const Route = createFileRoute("/sales/profile")({
  component: () => <ProfilePage employee={Route.useRouteContext().employee} />,
});