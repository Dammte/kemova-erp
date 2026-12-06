import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "./middleware";

const req = (url: string, headers: Record<string, string> = {}) => new NextRequest(url, { headers });

describe("middleware", () => {
  it("sends anonymous visitors to the login on the address they used, not localhost", () => {
    const res = middleware(
      req("http://localhost:3000/ordenes", { host: "erp.kemova.es", "x-forwarded-proto": "https" }),
    );
    expect(res.headers.get("location")).toBe("https://erp.kemova.es/login?next=%2Fordenes");
  });

  it("prefers the forwarded host", () => {
    const res = middleware(req("http://localhost:3000/", { "x-forwarded-host": "erp.kemova.es", host: "localhost:3000" }));
    expect(res.headers.get("location")).toBe("http://erp.kemova.es/login");
  });

  it("keeps working without proxy headers", () => {
    const res = middleware(req("http://localhost:3000/panel"));
    expect(res.headers.get("location")).toBe("http://localhost:3000/login?next=%2Fpanel");
  });

  it("lets public pages and signed-in users through", () => {
    expect(middleware(req("http://localhost:3000/localiza")).headers.get("location")).toBeNull();
    // The counter's «Localizar reparación» is not the customers' page: it needs a session.
    expect(middleware(req("http://localhost:3000/localizar")).headers.get("location")).toBe(
      "http://localhost:3000/login?next=%2Flocalizar",
    );
    expect(
      middleware(req("http://localhost:3000/panel", { cookie: "__Host-sid=abc" })).headers.get("location"),
    ).toBeNull();
  });
});
