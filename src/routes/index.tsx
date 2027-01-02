import { RootLayout } from "@/Layout";
import { LoadingPage } from "@/components/LoadingPage";
import { NotFoundPage } from "@/components/NotFoundPage";
import { RouteError } from "@/components/RouteError";
import { RequireAdmin, RequireAuth, RequireStaff } from "@/routes/guards";
import type { ComponentType } from "react";
import { createBrowserRouter, type RouteObject } from "react-router-dom";

function page<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return async () => ({ Component: (await load())[name] });
}

export const routes: RouteObject[] = [
  {
    Component: RootLayout,
    HydrateFallback: LoadingPage,
    ErrorBoundary: RouteError,
    children: [
      { path: "/", lazy: page(() => import("@/modules/landing/LandingPage"), "LandingPage") },
      {
        path: "/contact",
        lazy: page(() => import("@/modules/contact/ContactPage"), "ContactPage"),
      },
      { path: "/login", lazy: page(() => import("@/modules/auth/LoginPage"), "LoginPage") },
      {
        path: "/register",
        lazy: page(() => import("@/modules/auth/RegisterPage"), "RegisterPage"),
      },
      {
        path: "/contests/:slug",
        lazy: page(() => import("@/modules/contests/ContestDetailPage"), "ContestDetailPage"),
      },
      {
        path: "/contests/:slug/arena",
        lazy: page(() => import("@/modules/contests/ContestArenaPage"), "ContestArenaPage"),
      },
      {
        path: "/contests/:slug/results",
        lazy: page(() => import("@/modules/contests/ContestResultsPage"), "ContestResultsPage"),
      },
      {
        path: "/aptitude/:id",
        lazy: page(() => import("@/modules/aptitude/AptitudeExamPage"), "AptitudeExamPage"),
      },
      {
        path: "/aptitude/:id/analysis",
        lazy: page(() => import("@/modules/aptitude/AptitudeAnalysisPage"), "AptitudeAnalysisPage"),
      },
      {
        Component: RequireAuth,
        children: [
          {
            path: "/dashboard",
            lazy: page(() => import("@/modules/dashboard/DashboardPage"), "DashboardPage"),
          },
          {
            path: "/profile",
            lazy: page(() => import("@/modules/profile/ProfilePage"), "ProfilePage"),
          },
          {
            path: "/problems",
            lazy: page(() => import("@/modules/problems/ProblemsPage"), "ProblemsPage"),
          },
          {
            path: "/problems/:slug",
            lazy: page(
              () => import("@/modules/problems/ProblemWorkspacePage"),
              "ProblemWorkspacePage",
            ),
          },
          {
            path: "/contests",
            lazy: page(() => import("@/modules/contests/ContestsPage"), "ContestsPage"),
          },
          {
            path: "/contests/:slug/sections",
            lazy: page(
              () => import("@/modules/contests/ContestSectionsPage"),
              "ContestSectionsPage",
            ),
          },
          {
            path: "/contests/:slug/sections/:kind",
            lazy: page(
              () => import("@/modules/contests/ContestSectionExamPage"),
              "ContestSectionExamPage",
            ),
          },
          {
            path: "/aptitude",
            lazy: page(() => import("@/modules/aptitude/AptitudeListPage"), "AptitudeListPage"),
          },
        ],
      },
      {
        path: "/admin",
        Component: RequireStaff,
        children: [
          {
            index: true,
            lazy: page(
              () => import("@/modules/admin-dashboard/AdminDashboardPage"),
              "AdminDashboardPage",
            ),
          },
          {
            path: "aptitude",
            lazy: page(
              () => import("@/modules/aptitude/admin/AdminAptitudePage"),
              "AdminAptitudePage",
            ),
          },
          {
            path: "contests",
            lazy: page(
              () => import("@/modules/contests/admin/AdminContestsPage"),
              "AdminContestsPage",
            ),
          },
          {
            path: "contests/new",
            lazy: page(
              () => import("@/modules/contests/admin/CreateContestPage"),
              "CreateContestPage",
            ),
          },
          {
            path: "contests/:id/edit",
            lazy: page(() => import("@/modules/contests/admin/EditContestPage"), "EditContestPage"),
          },
          {
            path: "contests/:id/analysis",
            lazy: page(
              () => import("@/modules/contests/admin/ContestAnalysisPage"),
              "ContestAnalysisPage",
            ),
          },
          {
            path: "plagiarism",
            lazy: page(() => import("@/modules/plagiarism/PlagiarismPage"), "PlagiarismPage"),
          },
          {
            path: "plagiarism/:contestId",
            lazy: page(
              () => import("@/modules/plagiarism/ContestReportsPage"),
              "ContestReportsPage",
            ),
          },
          {
            path: "plagiarism/:contestId/:reportId",
            lazy: page(
              () => import("@/modules/plagiarism/PlagiarismReviewPage"),
              "PlagiarismReviewPage",
            ),
          },
          {
            path: "problems",
            lazy: page(
              () => import("@/modules/problems/admin/AdminProblemsPage"),
              "AdminProblemsPage",
            ),
          },
          {
            path: "problems/new",
            lazy: page(
              () => import("@/modules/problems/admin/CreateProblemPage"),
              "CreateProblemPage",
            ),
          },
          {
            path: "problems/:id/edit",
            lazy: page(() => import("@/modules/problems/admin/EditProblemPage"), "EditProblemPage"),
          },
          {
            path: "students",
            lazy: page(() => import("@/modules/colleges/StudentsPage"), "StudentsPage"),
          },
          {
            path: "submissions",
            lazy: page(
              () => import("@/modules/submissions/AdminSubmissionsPage"),
              "AdminSubmissionsPage",
            ),
          },
          {
            path: "submissions/:id",
            lazy: page(
              () => import("@/modules/submissions/AdminSubmissionDetailPage"),
              "AdminSubmissionDetailPage",
            ),
          },
        ],
      },
      {
        path: "/admin",
        Component: RequireAdmin,
        children: [
          {
            path: "colleges",
            lazy: page(() => import("@/modules/colleges/CollegesPage"), "CollegesPage"),
          },
          {
            path: "users",
            lazy: page(() => import("@/modules/users/AdminUsersPage"), "AdminUsersPage"),
          },
        ],
      },
      { path: "*", Component: NotFoundPage },
    ],
  },
];

export const createRouter = () =>
  createBrowserRouter(routes, { basename: import.meta.env.BASE_URL });
