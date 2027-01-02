import { matchRoutes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { RequireAdmin, RequireAuth, RequireStaff } from "@/routes/guards";
import { routes } from "@/routes";

const guards = [RequireAuth, RequireStaff, RequireAdmin];

function inspect(path: string) {
  const matches = matchRoutes(routes, path) ?? [];
  return {
    guard: guards.find((guard) => matches.some(({ route }) => route.Component === guard)),
    leaf: matches.at(-1)?.route,
  };
}

const expected: Array<[string, (typeof guards)[number] | undefined]> = [
  ["/", undefined],
  ["/contact", undefined],
  ["/login", undefined],
  ["/register", undefined],
  ["/contests/spring", undefined],
  ["/contests/spring/arena", undefined],
  ["/contests/spring/results", undefined],
  ["/aptitude/1", undefined],
  ["/aptitude/1/analysis", undefined],
  ["/dashboard", RequireAuth],
  ["/profile", RequireAuth],
  ["/problems", RequireAuth],
  ["/problems/two-sum", RequireAuth],
  ["/contests", RequireAuth],
  ["/contests/spring/sections", RequireAuth],
  ["/contests/spring/sections/APTITUDE", RequireAuth],
  ["/aptitude", RequireAuth],
  ["/admin", RequireStaff],
  ["/admin/aptitude", RequireStaff],
  ["/admin/contests", RequireStaff],
  ["/admin/contests/new", RequireStaff],
  ["/admin/contests/1/edit", RequireStaff],
  ["/admin/contests/1/analysis", RequireStaff],
  ["/admin/plagiarism", RequireStaff],
  ["/admin/plagiarism/1", RequireStaff],
  ["/admin/plagiarism/1/2", RequireStaff],
  ["/admin/problems", RequireStaff],
  ["/admin/problems/new", RequireStaff],
  ["/admin/problems/1/edit", RequireStaff],
  ["/admin/students", RequireStaff],
  ["/admin/submissions", RequireStaff],
  ["/admin/submissions/1", RequireStaff],
  ["/admin/colleges", RequireAdmin],
  ["/admin/users", RequireAdmin],
];

describe("route table", () => {
  it.each(expected)("resolves %s with the right guard", (path, guard) => {
    const { guard: actual, leaf } = inspect(path);
    expect(actual).toBe(guard);
    expect(leaf?.lazy).toBeTypeOf("function");
  });

  it("falls back to the not-found page", () => {
    expect(inspect("/nope").leaf?.path).toBe("*");
  });

  it("loads a component for every lazy route", { timeout: 60_000 }, async () => {
    for (const [path] of expected) {
      const load = inspect(path).leaf?.lazy as () => Promise<{ Component: unknown }>;
      expect((await load()).Component, path).toBeTypeOf("function");
    }
  });
});
