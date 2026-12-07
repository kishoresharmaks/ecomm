import { afterEach, describe, expect, it, vi } from "vitest";
import { getJson } from "../../lib/api";
import {
  requestDeliveryAccountDeletion,
  sellerToCustomerDistanceLabel,
  sellerToCustomerDistancesKm,
  shipmentDistanceLabel,
  type DeliveryOrder,
} from "./delivery-api";

const baseOrder: DeliveryOrder = {
  id: "order_1",
  orderNumber: "ORD-1",
  orderStatus: "CONFIRMED",
  paymentStatus: "PENDING",
  deliveryStatus: "PENDING",
  totalPaise: 10000,
  currency: "INR",
  shippingAddressSnapshot: {
    fullName: "Customer",
    latitude: 12.9716,
    longitude: 77.5946,
  },
  shipments: [
    {
      id: "shipment_1",
      shipmentNumber: "SHP-1",
      sellerId: "seller_1",
      seller: {
        id: "seller_1",
        storeName: "Seller",
        pickupAddress: {
          latitude: 12.9352,
          longitude: 77.6245,
        },
      },
      subtotalPaise: 10000,
      shippingPaise: 0,
      codSurchargePaise: 0,
      deliveryMode: "LOCAL_DELIVERY_PARTNER",
      status: "PENDING",
    },
  ],
};

describe("sellerToCustomerDistanceLabel", () => {
  it("returns an approximate seller-to-customer distance in km", () => {
    expect(sellerToCustomerDistancesKm(baseOrder)[0]).toBeGreaterThan(5);
    expect(sellerToCustomerDistanceLabel(baseOrder)).toMatch(/^Approx seller to customer: \d+\.\d km$/);
  });

  it("returns exact server-calculated road distance when shipment.distanceKm is provided", () => {
    const orderWithRoadDistance: DeliveryOrder = {
      ...baseOrder,
      shipments: [
        {
          ...baseOrder.shipments![0]!,
          distanceKm: 5.2,
          distanceAccuracy: "ROAD_ROUTE",
        },
      ],
    };
    expect(sellerToCustomerDistancesKm(orderWithRoadDistance)).toEqual([5.2]);
    expect(sellerToCustomerDistanceLabel(orderWithRoadDistance)).toBe("Road distance: 5.2 km");
  });

  it("returns road distance range when multiple shipments have distinct road distances", () => {
    const orderWithMultipleDistances: DeliveryOrder = {
      ...baseOrder,
      shipments: [
        {
          ...baseOrder.shipments![0]!,
          id: "shp_1",
          sellerId: "seller_1",
          distanceKm: 4.1,
        },
        {
          ...baseOrder.shipments![0]!,
          id: "shp_2",
          sellerId: "seller_2",
          distanceKm: 6.8,
        },
      ],
    };
    expect(sellerToCustomerDistanceLabel(orderWithMultipleDistances)).toBe("Road distance: 4.1 km-6.8 km");
  });

  it("returns straight-line label when server distanceAccuracy is marked STRAIGHT_LINE", () => {
    const orderWithStraightLine: DeliveryOrder = {
      ...baseOrder,
      shipments: [
        {
          ...baseOrder.shipments![0]!,
          distanceKm: 5.2,
          distanceAccuracy: "STRAIGHT_LINE",
        },
      ],
    };
    expect(sellerToCustomerDistanceLabel(orderWithStraightLine)).toBe("Approx seller to customer: 5.2 km");
  });

  it("returns null when either pickup or customer coordinates are missing and no distanceKm is provided", () => {
    expect(sellerToCustomerDistanceLabel({ ...baseOrder, shippingAddressSnapshot: null })).toBeNull();
    expect(sellerToCustomerDistanceLabel({ ...baseOrder, shipments: [] })).toBeNull();
  });
});

describe("shipmentDistanceLabel", () => {
  it("formats server-calculated road distance for individual shipment", () => {
    const shipment = {
      ...baseOrder.shipments![0]!,
      distanceKm: 5.2,
      distanceAccuracy: "ROAD_ROUTE",
    };
    expect(shipmentDistanceLabel(shipment, baseOrder.shippingAddressSnapshot)).toBe("Road distance: 5.2 km");
  });

  it("falls back to approx distance when shipment.distanceKm is missing but coordinates are present", () => {
    const shipment = baseOrder.shipments![0]!;
    expect(shipmentDistanceLabel(shipment, baseOrder.shippingAddressSnapshot)).toMatch(/^Approx distance: \d+\.\d km$/);
  });

  it("returns null when coordinates are unavailable", () => {
    const shipment = { ...baseOrder.shipments![0]!, seller: null };
    expect(shipmentDistanceLabel(shipment, null)).toBeNull();
  });
});

describe("mobile API query serialization", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("serializes array filters as repeated query parameters", async () => {
    const fetchMock = vi.fn(async (_input: Parameters<typeof fetch>[0], _init?: Parameters<typeof fetch>[1]) =>
      new Response("{}", { headers: { "Content-Type": "application/json" }, status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await getJson({
      path: "/delivery/orders",
      searchParams: { deliveryStatus: ["PENDING", "PACKED"] },
    });

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("deliveryStatus=PENDING&deliveryStatus=PACKED");
  });

  it("submits authenticated delivery partner account deletion support request", async () => {
    const fetchMock = vi.fn(async (_input: Parameters<typeof fetch>[0], _init?: Parameters<typeof fetch>[1]) =>
      new Response(JSON.stringify({ id: "req_1", status: "OPEN", subject: "Delivery partner account deletion request" }), {
        headers: { "Content-Type": "application/json" },
        status: 201,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await requestDeliveryAccountDeletion({ bearerToken: "tok_123" });
    expect(result.id).toBe("req_1");
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/support-requests/authenticated");
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      topic: "DELIVERY",
      requesterType: "DELIVERY_PARTNER",
      preferredContactChannel: "EMAIL",
    });
  });
});
