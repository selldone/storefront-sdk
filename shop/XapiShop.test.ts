import { createHash, webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { XapiShop } from "./XapiShop";

vi.mock("@selldone/core-js/helper/local-storage/StorefrontLocalStorages", () => ({
  StorefrontLocalStorages: { GetShopHistoryGuestAllCodes: () => ({ limit: () => ["guest"] }) },
}));

const get = vi.fn();
const menus = [{ shop_id: 7, type: "HEADER", enable: true, menu: [{ title: "Home" }] }];
const page = { id: 7, name: "demo", storefront_info: 1, menus_version: "a".repeat(32), menus };

beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("axios", { get });
  vi.stubGlobal("XAPI", { GET_SHOP_INFO: (name: string) => "/shops/@" + name + "/info" });
  vi.stubGlobal("shop", page);
});

afterEach(() => {
  get.mockReset();
  vi.unstubAllGlobals();
});

it("keeps the original fetchShop request on any layout, even on an optimized page", async () => {
  const client = new XapiShop("demo");
  get.mockResolvedValue({ data: { shop: page } });
  expect((await client.fetchShop()).shop).toBe(page);
  expect(get.mock.lastCall?.[1].params).toEqual({ guest_codes: ["guest"], refresh: null });
  vi.stubGlobal("shop", { ...page, storefront_info: undefined });
  await client.fetchStorefrontShop(true);
  expect(get.mock.lastCall?.[1].params).toEqual({ guest_codes: ["guest"], refresh: 1 });
});

it("restores only confirmed public fields from the request snapshot, without a second request", async () => {
  const gateways = [{ code: "cod_usd", name: "پرداخت / USD".repeat(14), limit: 10 }];
  const fresh = [{ from: "USD", to: "EUR", rate: 0.92 }];
  vi.stubGlobal("shop", { ...page, gateways, shop_exchange_rates: fresh, guest_code: "x".repeat(200) });
  const expected = createHash("sha256").update(JSON.stringify([7, "gateways", gateways])).digest("hex").slice(0, 32);
  get.mockResolvedValue({ data: { shop: { id: 7, storefront_info: 1, unchanged: ["gateways", "guest_code"],
    shop_exchange_rates: fresh, campaign: null, menus: [] } } });
  const response = new XapiShop("demo").fetchStorefrontShop();
  gateways[0].limit = 20;
  const { shop } = await response;
  expect(get).toHaveBeenCalledTimes(1);
  expect(get.mock.lastCall?.[1].params).toEqual({
    guest_codes: ["guest"], refresh: null, storefront_info: "1", gateways_version: expected, menus_version: page.menus_version,
  });
  expect(shop.gateways[0].limit).toBe(10);
  expect(shop.shop_exchange_rates).toBe(fresh);
  expect(shop.campaign).toBeNull();
  expect(shop).not.toHaveProperty("guest_code");
  expect(shop).not.toHaveProperty("unchanged");
});

it("accepts complete fields from the server when browser hashing is unavailable", async () => {
  vi.stubGlobal("crypto", {});
  vi.stubGlobal("shop", { ...page, filters: { label: "x".repeat(200) } });
  get.mockResolvedValue({ data: { shop: { id: 7, filters: [], menus: [] } } });
  const response = await new XapiShop("demo").fetchStorefrontShop();
  expect(get.mock.lastCall?.[1].params).not.toHaveProperty("filters_version");
  expect(response.shop).toHaveProperty("filters", []);
  expect(get).toHaveBeenCalledTimes(1);
});

it("reuses the matching page menu on the existing request even if the current page changes", async () => {
  get.mockResolvedValue({ data: { shop: { id: 7, menus_version: page.menus_version } } });
  const result = new XapiShop("demo").fetchStorefrontShop();
  vi.stubGlobal("shop", { id: 8, name: "other", menus: [] });
  expect((await result).shop.menus).toBe(menus);
  expect(get).toHaveBeenCalledTimes(1);
  expect(get.mock.calls[0][1].params).toMatchObject({ guest_codes: ["guest"], menus_version: page.menus_version });
});

it("uses the response after an edit, translation, removal or a full response from an older server", async () => {
  const client = new XapiShop("demo");
  for (const update of [
    { menus: [{ ...menus[0], menu: [{ title: "New" }] }], menus_version: "b".repeat(32) },
    { menus: [] },
    { menus: [{ ...menus[0], enable: false }] },
  ]) {
    get.mockResolvedValueOnce({ data: { shop: { id: 7, ...update } } });
    expect((await client.fetchStorefrontShop(true)).shop.menus).toBe(update.menus);
  }
  expect(get).toHaveBeenCalledTimes(3);
  expect(get.mock.calls[0][1].params.refresh).toBe(1);
});

it("never borrows a menu from a different shop or an incomplete page", async () => {
  const client = new XapiShop("demo");
  for (const initial of [
    undefined,
    { ...page, name: "other" },
    { ...page, menus: [] },
    { ...page, menus: [{ shop_id: 7 }] },
    { ...page, menus: [{ ...menus[0], shop_id: 8 }] },
    { ...page, menus_version: undefined },
  ]) {
    vi.stubGlobal("shop", initial);
    get.mockResolvedValueOnce({ data: { shop: { id: 7, menus: [] } } });
    await client.fetchStorefrontShop();
    expect(get.mock.lastCall?.[1].params.menus_version).toBeUndefined();
  }
  vi.stubGlobal("shop", page);
  get.mockResolvedValueOnce({ data: { shop: { id: 8, menus_version: page.menus_version } } });
  expect((await client.fetchStorefrontShop()).shop.menus).toBeUndefined();
});
