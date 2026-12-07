import "reflect-metadata";
import { BadRequestException, ValidationPipe } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import {
  UpdateDeliveryPartnerProfileDto,
  UpdateOwnDeliveryPartnerProfileDto,
} from "./delivery-operations.dto";

const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

describe("UpdateOwnDeliveryPartnerProfileDto", () => {
  it("preserves null when clearing base coordinates and service radius", async () => {
    const transformed = (await pipe.transform(
      {
        isAvailable: true,
        baseLatitude: null,
        baseLongitude: null,
        serviceRadiusKm: null,
      },
      { type: "body", metatype: UpdateOwnDeliveryPartnerProfileDto },
    )) as UpdateOwnDeliveryPartnerProfileDto;

    expect(transformed.baseLatitude).toBeNull();
    expect(transformed.baseLongitude).toBeNull();
    expect(transformed.serviceRadiusKm).toBeNull();
  });

  it("parses numeric strings and preserves omitted optional fields", async () => {
    const transformed = (await pipe.transform(
      {
        baseLatitude: "11.0168",
        baseLongitude: "76.9558",
        serviceRadiusKm: "15",
      },
      { type: "body", metatype: UpdateOwnDeliveryPartnerProfileDto },
    )) as UpdateOwnDeliveryPartnerProfileDto;

    expect(transformed.baseLatitude).toBe(11.0168);
    expect(transformed.baseLongitude).toBe(76.9558);
    expect(transformed.serviceRadiusKm).toBe(15);
    expect(transformed.phone).toBeUndefined();
  });

  it("rejects invalid coordinates and out-of-range service radius", async () => {
    await expect(
      pipe.transform(
        { baseLatitude: 999, serviceRadiusKm: 0 },
        { type: "body", metatype: UpdateOwnDeliveryPartnerProfileDto },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe("UpdateDeliveryPartnerProfileDto", () => {
  it("preserves null coordinates and service radius for admin/courier updates", async () => {
    const transformed = (await pipe.transform(
      {
        baseLatitude: null,
        baseLongitude: null,
        serviceRadiusKm: null,
      },
      { type: "body", metatype: UpdateDeliveryPartnerProfileDto },
    )) as UpdateDeliveryPartnerProfileDto;

    expect(transformed.baseLatitude).toBeNull();
    expect(transformed.baseLongitude).toBeNull();
    expect(transformed.serviceRadiusKm).toBeNull();
  });
});
