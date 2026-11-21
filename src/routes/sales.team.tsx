import { createFileRoute, redirect } from "@tanstack/react-router";
import { TeamPage } from "@/components/employee/TeamPage";

export const Route = createFileRoute("/sales/team")({
  beforeLoad: ({ context }) => {
    if (context.employee.role !== "manager") throw redirect({ to: "/sales" });
  },
  component: () => <TeamPage />,
});