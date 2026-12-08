import { Inject, Injectable } from "@nestjs/common";
import { ApprovalStatus, OrderStatus } from "@indihub/database";
import { LocalResponseCache } from "../../common/cache/local-response-cache";
import { PrismaService } from "../../prisma/prisma.service";

@Injectable()
export class AdminDashboardService {
  private readonly localCache = new LocalResponseCache(8);

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getSummary() {
    return this.localCache.getOrLoad(
      "admin:dashboard:summary",
      { ttlMs: 15_000, staleWhileRevalidateMs: 45_000 },
      async () => {
        const [customers, pendingSellers, pendingProducts, orders, b2bEnquiries] =
          await Promise.all([
            this.prisma.client.customer.count(),
            this.prisma.client.seller.count({
              where: { approvalStatus: ApprovalStatus.PENDING_APPROVAL },
            }),
            this.prisma.client.product.count({
              where: { approvalStatus: ApprovalStatus.PENDING_APPROVAL },
            }),
            this.prisma.client.order.count({
              where: { orderStatus: { not: OrderStatus.CANCELLED } },
            }),
            this.prisma.client.b2BEnquiry.count(),
          ]);

        return {
          customers,
          pendingSellers,
          pendingProducts,
          activeOrders: orders,
          b2bEnquiries,
        };
      },
    );
  }
}
