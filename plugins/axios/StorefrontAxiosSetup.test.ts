import axios, { type AxiosAdapter } from "axios";
import { expect, it, vi } from "vitest";
import { StorefrontAxiosSetup } from "./StorefrontAxiosSetup";

it("keeps same-origin storefront requests independent of the dashboard session", async () => {
  document.head.innerHTML = `
    <meta name="shop-name" content="sample-store">
    <meta name="service-url" content="https://example.test">
    <meta name="selldone-xapi" content="/xapi">
    <meta name="csrf-token" content="sample-session-csrf">
  `;
  vi.stubGlobal("$cookies", { get: () => null });
  StorefrontAxiosSetup();

  const adapter: AxiosAdapter = async config => ({
    config,
    data: null,
    headers: {},
    status: 200,
    statusText: "OK",
  });

  const guest = await axios.get("/xapi/shops/@sample-store/info", {
    adapter,
    headers: { "S-Guest": "sample-guest", "X-XSRF-TOKEN": "sample-xsrf" },
  });
  expect(guest.config.headers.has("X-CSRF-TOKEN")).toBe(false);
  expect(guest.config.headers.has("X-XSRF-TOKEN")).toBe(false);
  expect(guest.config.withXSRFToken).toBe(false);
  expect(guest.config.headers.get("S-Guest")).toBe("sample-guest");

  const buyer = await axios.post("/xapi/shops/@sample-store/cart-shares/sample", { currency: "USD" }, {
    adapter,
    headers: { Authorization: "Bearer sample-buyer" },
  });
  expect(buyer.config.headers.get("Authorization")).toBe("Bearer sample-buyer");
  expect(buyer.config.headers.has("X-CSRF-TOKEN")).toBe(false);

  const dashboard = await axios.get("/api/shops", { adapter });
  expect(dashboard.config.headers.get("X-CSRF-TOKEN")).toBe("sample-session-csrf");
  expect(dashboard.config.withXSRFToken).toBeUndefined();
});
