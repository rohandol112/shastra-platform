import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { setAuthToken } from "@/lib/api";
import type { AuthUser, UserRole } from "@/modules/auth/types";
import { useAuthStore } from "@/modules/auth/useAuthStore";
import { RequireAdmin, RequireAuth, RequireStaff } from "@/routes/guards";

function LoginProbe() {
  return <p>login {new URLSearchParams(useLocation().search).get("redirect")}</p>;
}

function visit(path: string) {
  const router = createMemoryRouter(
    [
      { path: "/login", element: <LoginProbe /> },
      { path: "/dashboard", element: <p>dashboard</p> },
      { Component: RequireAuth, children: [{ path: "/problems", element: <p>problems</p> }] },
      { Component: RequireStaff, children: [{ path: "/admin", element: <p>staff area</p> }] },
      { Component: RequireAdmin, children: [{ path: "/admin/users", element: <p>users</p> }] },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
}

function signIn(role: UserRole) {
  setAuthToken("token");
  useAuthStore.setState({ token: "token", user: { id: "1", role } as AuthUser });
}

describe("route guards", () => {
  beforeEach(() => {
    setAuthToken(null);
    useAuthStore.setState({ token: null, user: null, hydrated: true, loading: false });
  });

  it("sends guests to login with a return path", async () => {
    visit("/problems");
    expect(await screen.findByText("login /problems")).toBeInTheDocument();
  });

  it("waits for the profile when only a token is present", () => {
    useAuthStore.setState({ token: "token" });
    visit("/problems");
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it.each<[UserRole, string, string]>([
    ["USER", "/problems", "problems"],
    ["USER", "/admin", "dashboard"],
    ["TEACHER", "/admin", "staff area"],
    ["TEACHER", "/admin/users", "dashboard"],
    ["ADMIN", "/admin/users", "users"],
  ])("routes %s visiting %s to %s", async (role, path, expected) => {
    signIn(role);
    visit(path);
    expect(await screen.findByText(expected)).toBeInTheDocument();
  });
});
