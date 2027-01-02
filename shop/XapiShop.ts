/*
 * Copyright (c) 2023. Selldone® Business OS™
 *
 * Author: M.Pajuhaan
 * Web: https://selldone.com
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 *
 * All rights reserved. In the weave of time, where traditions and innovations intermingle, this content was crafted.
 * From the essence of thought, through the corridors of creativity, each word, and sentiment has been molded.
 * Not just to exist, but to inspire. Like an artist's stroke or a sculptor's chisel, every nuance is deliberate.
 * Our journey is not just about reaching a destination, but about creating a masterpiece.
 * Tread carefully, for you're treading on dreams.
 */

import { APIAbstract } from "@selldone/core-js/server/APIAbstract";
import type { Map as ShopMap } from "@selldone/core-js/models/shop/map/map.model";
import {XapiExchangeRate} from "./exchange-rates/XapiExchangeRate";
import type { ExchangeRate } from "@selldone/core-js/models/shop/payment/exchange_rate.model";
import {StorefrontLocalStorages} from "@selldone/core-js/helper/local-storage/StorefrontLocalStorages";
import {Shop} from "@selldone/core-js/models/shop/shop.model";
import type {Basket} from "@selldone/core-js/models/shop/order/basket/basket.model";
import {XapiLanguage} from "./language/XapiLanguage";
import {Popup} from "@selldone/core-js/models/shop/popup/popup.model";
import type {GatewayQue} from "@selldone/core-js/models/shop/payment/gateway-que.model";
import {Club} from "@selldone/core-js/models/shop/club/club.model";
import {Transportation} from "@selldone/core-js/models/shop/transportation/transportation.model";
import {Gateway} from "@selldone/core-js/models/shop/gateway/gateway.model";
import {ShopMenu} from "@selldone/core-js/models/shop/design/menu.model";
import {ProductBadge} from "@selldone/core-js/models/shop/product/badge.model";

/**
 * The `XapiShop` class provides an interface to interact with the shop-related
 * services on the backend, particularly around retrieving shop information.
 * It extends the base `APIAbstract` class.
 *
 * @extends APIAbstract
 */
export class XapiShop extends APIAbstract {
  /** Name of the shop for which the API operations will be performed. */
  public shop_name: string;

  /**
   * API abstraction for exchange rate related operations.
   */
  public exchange: XapiExchangeRate;

  /**
   * API abstraction for language related operations.
   */
  public language: XapiLanguage;

  /**
   * Creates an instance of the `XapiShop`.
   *
   * @param shop_name - Name of the shop.
   */
  constructor(shop_name: string) {
    super();
    this.shop_name = shop_name;

    this.exchange = new XapiExchangeRate(shop_name);
    this.language = new XapiLanguage(shop_name);
  }

  /**
   * Fetches information about a shop. Each call counts as a visit, unless it is a refresh.
   *
   * @param refresh - Set it to true to load the data again during the same visit, for example after a sign-in or a
   * language change. It counts no visit and returns only a popup that is not in the `S-Pops` header.
   * @returns Promise that resolves with shop information.
   */
  public fetchShop(
    refresh: boolean = false,
  ): Promise<XapiShop.IGetShopInfoResponse> {
    return this.requestShop(refresh);
  }

  private requestShop(refresh: boolean, query: Record<string, string> = {}) {
    const url = window.XAPI.GET_SHOP_INFO(this.shop_name);
    // @ts-ignore
    const guest_codes = StorefrontLocalStorages.GetShopHistoryGuestAllCodes().limit(10); // We use it to get pending transactions!
    return this.getNow<XapiShop.IGetShopInfoResponse>(url, {
      guest_codes, refresh: refresh ? 1 : null, ...query,
    });
  }

  /**
   * The default storefront opts in with storefront_info=1. Reuse only public fields
   * confirmed unchanged by the response. Custom layouts can always call fetchShop for full data.
   */
  public async fetchStorefrontShop(refresh = false): Promise<XapiShop.IGetShopInfoResponse> {
    const current = window.shop as Partial<XapiShop.IGetShopInfoResponse["shop"]> & Record<string, unknown>;
    if (current?.storefront_info !== 1 || !current.id || current.name !== this.shop_name) {
      return this.fetchShop(refresh);
    }

    const { id, menus, menus_version } = current;
    const query: Record<string, string> = { storefront_info: "1" };
    if (menus_version && Array.isArray(menus) && menus.length &&
      menus.every(row => row?.shop_id === id && row.menu !== undefined)) {
      query.menus_version = menus_version;
    }

    // Keep the exact snapshot we sent. Vue can edit a field or switch shops while the request is in flight.
    const snapshots = new Map<string, string>();
    const fields = ["gateways", "shop_exchange_rates", "filters", "options", "countries",
      "socials", "product_badges", "info", "transportations", "campaign"];
    if (window.crypto?.subtle && typeof TextEncoder !== "undefined") {
      const encoder = new TextEncoder();
      await Promise.all(fields.map(async field => {
        if (current[field] == null) return;
        try {
          const snapshot = JSON.stringify([id, field, current[field]]);
          if (snapshot.length < 128) return; // Small fields cost less to send than to validate.
          const digest = await window.crypto.subtle.digest("SHA-256", encoder.encode(snapshot));
          query[field + "_version"] = Array.from(new Uint8Array(digest, 0, 16), b => b.toString(16).padStart(2, "0")).join("");
          snapshots.set(field, snapshot);
        } catch {
          // No validator means the same request will include the full field.
        }
      }));
    }

    const data = await this.requestShop(refresh, query);
    const shop = data.shop;
    if (shop?.id !== id) return data;
    if (menus && query.menus_version && shop.menus_version === query.menus_version && shop.menus === undefined) {
      shop.menus = menus;
    }
    if (shop.storefront_info === 1 && Array.isArray(shop.unchanged)) {
      for (const field of shop.unchanged) {
        const snapshot = snapshots.get(field);
        if (snapshot && !Object.prototype.hasOwnProperty.call(shop, field)) {
          Object.assign(shop, { [field]: JSON.parse(snapshot)[2] });
        }
      }
      delete shop.unchanged;
    }
    return data;
  }
}

//█████████████████████████████████████████████████████████████
//―――――――――――――――― 🦫 Types ――――――――――――――――
//█████████████████████████████████████████████████████████████

export namespace XapiShop {
  /**
   * Represents the response returned when fetching shop information.
   */
  export interface IGetShopInfoResponse {
    success: boolean;
    shop: Shop & {
      transportations: Transportation[];
      shop_exchange_rates: ExchangeRate[];
      gateways: Gateway[];
      menus: ShopMenu[];
      /** Identifies the localized menu already available on this page. */
      menus_version?: string;
      storefront_info?: 1;
      unchanged?: string[];
      product_badges: ProductBadge[];

      /**
       * The currently active popup intended for the customer's display.
       * It's determined by the [S-Pops] header sent by the client (webapp).
       * [S-Pops] follows a JSON structure: {key(popup_id):Date, last:Current Date}.
       * The backend also appends this popup's ID with the current date to the `seen_pops` in the response.
       */
      popup?: Partial<Popup>;

      /**
       * 🥶 Guest code (use for guest basket)
       */
      guest_code?: string | null;
    };

    baskets?: Basket[];

    /**
     * Pending payments for the current customer.
     */
    pending_transactions?: GatewayQue[] | null;

    /**
     * Current customer club.
     */
    club: Club | null;

    /**
     * Represents the state of an order.
     */
    orders_state: OrdersState[];

    /**
     * Represents a location with longitude and latitude.
     */
    initial_location: ShopMap.ILocation;

    /**
     * List of viewed popups. Their stringified values should be included in the [S-Pops] header of requests.
     */
    seen_pops?: ISeenPopup;
  }

  export interface OrdersState {
    count: number;
    delivery_state: string;
    type: string;
  }



  export interface ISeenPopup {
    last: string; // Date format

    [key: number]: string; // Date format
  }
}
