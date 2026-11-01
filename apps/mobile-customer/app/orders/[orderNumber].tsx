import {
  CreditCardIcon,
  DeliveryBox01Icon,
  DeliveryReturn01Icon,
  HeadsetIcon,
  Home01Icon,
  PackageIcon,
  ShoppingCart01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { EmptyState } from "../../src/components/empty-state";
import { RemoteImage } from "../../src/components/remote-image";
import { Screen } from "../../src/components/screen";
import { useMobileCustomerAuth } from "../../src/auth/mobile-auth-context";
import {
  formatMoney,
  formatOrderBaseAmount,
  formatOrderDisplayAmount,
  formatOrderDisplayTotal,
} from "../../src/features/market/mobile-market";
import {
  cancelCustomerOrder,
  getCustomerOrder,
  getReturnPolicySettings,
  type MobileOrderDetail,
} from "../../src/features/storefront/storefront-api";
import {
  canRetryRazorpayPayment,
  isPaidRazorpayStatus,
  razorpayStatusRetryMessage,
  runMobileRazorpayPayment,
  type MobileRazorpayPaymentStage,
} from "../../src/features/storefront/razorpay-payment";
import {
  accountErrorMessage,
  formatDate,
  formatDateTime,
  formatStatus,
  orderCanBeCancelled,
  RetryState,
  SignInRequiredState,
  StatusPill,
} from "../../src/features/account/account-ui";
import {
  activeOrderReturnRequest,
  availableReturnQuantityForResolution,
  defaultMobileReturnPolicySettings,
  isDeliveredStorePickupOrder,
  latestOrderReturnRequest,
  orderCanStartReturn,
  orderReturnPolicyState,
  itemReturnPolicyState,
} from "../../src/features/returns/return-eligibility";
import { isMobileReturnsEnabled } from "../../src/features/returns/return-feature";
import { returnsCopy } from "../../src/features/returns/return-copy";
import { resolveImageUrl } from "../../src/lib/image-url";
import { generateAndShareOrderInvoice } from "../../src/lib/invoice-pdf";
import { useReviewableItems } from "../../src/features/storefront/use-mobile-reviews";
import { colors } from "../../src/theme";

export default function OrderDetailScreen() {
  const params = useLocalSearchParams<{ orderNumber?: string }>();
  const orderNumber = Array.isArray(params.orderNumber) ? params.orderNumber[0] : params.orderNumber;
  const customerAuth = useMobileCustomerAuth();
  const queryClient = useQueryClient();
  const router = useRouter();
  const returnCopy = returnsCopy();
  const [cancelNote, setCancelNote] = useState("");
  const [paymentRetryMessage, setPaymentRetryMessage] = useState("");
  const [paymentRetryProgress, setPaymentRetryProgress] = useState<string | null>(null);
  const [invoiceError, setInvoiceError] = useState<string | null>(null);
  const [isGeneratingInvoice, setIsGeneratingInvoice] = useState(false);
  const mountedRef = useRef(true);
  const retryPaymentMutationResetRef = useRef<() => void>(() => undefined);
  const cancelMutationResetRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    return () => {
      mountedRef.current = false;
      retryPaymentMutationResetRef.current();
      cancelMutationResetRef.current();
    };
  }, []);

  const orderQuery = useQuery({
    queryKey: ["mobile-order-detail", customerAuth.authKey, orderNumber],
    queryFn: () => getCustomerOrder(customerAuth.authHeaders, orderNumber ?? ""),
    enabled: customerAuth.enabled && Boolean(orderNumber),
    refetchOnMount: "always",
  });
  const returnPolicyQuery = useQuery({
    queryKey: ["mobile-return-policy"],
    queryFn: getReturnPolicySettings,
    enabled: isMobileReturnsEnabled(customerAuth.authKey),
    staleTime: 5 * 60 * 1000,
  });
  const { items: reviewableItems, isLoading: reviewOptionsLoading } = useReviewableItems(orderNumber);

  const reviewOptionsByItem = useMemo(() => {
    const map = new Map<string, (typeof reviewableItems)[number]>();
    for (const opt of reviewableItems) {
      map.set(opt.orderItemId, opt);
    }
    return map;
  }, [reviewableItems]);

  const cancelMutation = useMutation({
    mutationFn: () => cancelCustomerOrder(customerAuth.authHeaders, orderNumber ?? "", cancelNote),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mobile-order-detail", customerAuth.authKey, orderNumber] }),
        queryClient.invalidateQueries({ queryKey: ["mobile-orders", customerAuth.authKey] }),
      ]);
      setCancelNote("");
    },
  });

  function setRazorpayStageText(stage: MobileRazorpayPaymentStage) {
    setPaymentRetryProgressIfMounted(
      stage === "provider-order"
        ? "Starting secure payment..."
        : stage === "verification"
          ? "Verifying payment..."
          : "Opening Razorpay...",
    );
  }

  function setPaymentRetryProgressIfMounted(value: string | null) {
    if (mountedRef.current) {
      setPaymentRetryProgress(value);
    }
  }

  function setPaymentRetryMessageIfMounted(value: string) {
    if (mountedRef.current) {
      setPaymentRetryMessage(value);
    }
  }

  async function refreshOrderPaymentState() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["mobile-order-detail", customerAuth.authKey, orderNumber] }),
      queryClient.invalidateQueries({ queryKey: ["mobile-orders", customerAuth.authKey] }),
    ]);
  }

  const retryPaymentMutation = useMutation({
    mutationFn: async () => {
      if (!orderNumber) {
        throw new Error("Order number is missing.");
      }

      setPaymentRetryMessageIfMounted("");
      const verification = await runMobileRazorpayPayment({
        auth: customerAuth.authHeaders,
        orderNumber,
        prefill: customerAuth.userProfile,
        onStageChange: setRazorpayStageText,
      });

      if (!isPaidRazorpayStatus(verification.status)) {
        throw new Error(razorpayStatusRetryMessage(verification.status));
      }

      return verification;
    },
    onSuccess: async () => {
      setPaymentRetryProgressIfMounted(null);
      setPaymentRetryMessageIfMounted("Payment verified successfully.");
      await refreshOrderPaymentState();
    },
    onError: async (error) => {
      setPaymentRetryProgressIfMounted(null);
      setPaymentRetryMessageIfMounted(error instanceof Error ? error.message : "Online payment was not completed.");
      await refreshOrderPaymentState();
    },
  });

  async function handleDownloadInvoice() {
    if (!order || isGeneratingInvoice) return;
    setIsGeneratingInvoice(true);
    setInvoiceError(null);
    try {
      await generateAndShareOrderInvoice(order);
    } catch (err) {
      setInvoiceError(err instanceof Error ? err.message : "Invoice could not be generated.");
    } finally {
      setIsGeneratingInvoice(false);
    }
  }

  retryPaymentMutationResetRef.current = retryPaymentMutation.reset;
  cancelMutationResetRef.current = cancelMutation.reset;

  useEffect(() => {
    if (!retryPaymentMutation.isPending && paymentRetryProgress) {
      setPaymentRetryProgress(null);
    }
  }, [paymentRetryProgress, retryPaymentMutation.isPending]);

  if (!orderNumber) {
    return (
      <Screen>
        <Stack.Screen options={{ headerShown: true, title: "Order detail" }} />
        <EmptyState title="Order not found" message="Open the order from your orders list." />
      </Screen>
    );
  }

  if (customerAuth.status === "loading" || customerAuth.status === "syncing" || orderQuery.isLoading) {
    return (
      <Screen>
        <Stack.Screen options={{ headerShown: true, title: orderNumber }} />
        <View style={styles.centerState}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.stateText}>Loading order...</Text>
        </View>
      </Screen>
    );
  }

  if (!customerAuth.enabled) {
    return (
      <>
        <Stack.Screen options={{ headerShown: true, title: "Order detail" }} />
        <SignInRequiredState title="Sign in to view order" message="Order details are linked to your 1HandIndia account." />
      </>
    );
  }

  if (orderQuery.isError) {
    return (
      <>
        <Stack.Screen options={{ headerShown: true, title: orderNumber }} />
        <RetryState
          title="Order could not load"
          message={accountErrorMessage(orderQuery.error, "Check your connection and refresh order detail.")}
          onRetry={() => void orderQuery.refetch()}
        />
      </>
    );
  }

  const order = orderQuery.data;
  if (!order) {
    return (
      <Screen padded={false}>
        <Stack.Screen options={{ headerShown: true, title: orderNumber }} />
        <View style={styles.centerState}>
          <EmptyState title="Order not found" message="This order is not available for this account." />
        </View>
      </Screen>
    );
  }

  const storePickupFinal = isDeliveredStorePickupOrder(order);
  const delivered = order.orderStatus === "DELIVERED" || order.deliveryStatus === "DELIVERED";
  const canCancel = !storePickupFinal && orderCanBeCancelled(order);
  const returnFeatureEnabled = isMobileReturnsEnabled(customerAuth.authKey);
  const returnPolicyData = returnPolicyQuery.data;
  const returnPolicy = returnPolicyData
    ? orderReturnPolicyState(order, returnPolicyData)
    : null;
  const activeReturn = activeOrderReturnRequest(order);
  const latestReturn = latestOrderReturnRequest(order);
  const hasAvailableReturnQuantity = order.items.some((item) =>
    returnPolicyData
      ? availableReturnQuantityForResolution(order, item, returnPolicyData, "REFUND") > 0 ||
        availableReturnQuantityForResolution(order, item, returnPolicyData, "REPLACEMENT") > 0
      : false,
  );
  const canStartReturn =
    !storePickupFinal &&
    returnFeatureEnabled &&
    !activeReturn &&
    hasAvailableReturnQuantity &&
    orderCanStartReturn(order) &&
    returnPolicy
      ? returnPolicy.refund.eligible || returnPolicy.replacement.eligible
      : false;
  const canRetryPayment = canRetryRazorpayPayment(order);
  const address = readShippingAddress(order);
  const timeline = buildTimeline(order);

  return (
    <Screen padded={false}>
      <Stack.Screen options={{ headerShown: true, title: order.orderNumber }} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View style={styles.heroIcon}>
              <HugeiconsIcon color={colors.primary} icon={PackageIcon} size={28} strokeWidth={2.1} />
            </View>
            <View style={styles.heroBody}>
              <Text style={styles.orderNumber}>{order.orderNumber}</Text>
              <Text style={styles.orderMeta}>Placed {formatDate(order.createdAt)}</Text>
            </View>
            <Text style={styles.orderTotal}>{formatOrderDisplayTotal(order)}</Text>
          </View>
          <View style={styles.statusRow}>
            <StatusPill label={order.orderStatus} tone={order.orderStatus === "CANCELLED" ? "danger" : "neutral"} />
            <StatusPill label={order.paymentStatus} tone={order.paymentStatus === "PAID" ? "success" : "warning"} />
            <StatusPill label={order.deliveryStatus} tone={order.deliveryStatus === "DELIVERED" ? "success" : "neutral"} />
          </View>
          <OrderProgress order={order} />
        </View>

        <Section icon={ShoppingCart01Icon} title="Items">
          {order.items.map((item) => {
            const reviewOption = reviewOptionsByItem.get(item.id);
            const canRate = delivered && reviewOption?.canReview && !reviewOption.alreadyReviewed;
            return (
              <View key={item.id} style={styles.itemCard}>
                <View style={styles.itemRow}>
                  <RemoteImage fallbackLabel={item.productNameSnapshot} style={styles.itemImage} uri={resolveImageUrl(item.product?.imageUrl)} />
                  <View style={styles.itemBody}>
                    <Text numberOfLines={2} style={styles.itemName}>{item.productNameSnapshot}</Text>
                    <Text numberOfLines={1} style={styles.itemMeta}>
                      Qty {item.quantity}
                      {item.seller?.storeName ? ` - ${item.seller.storeName}` : ""}
                    </Text>
                    <Text style={styles.itemMeta}>{formatMoney(item.unitPricePaise, item.currency ?? order.currency, "en-IN")} each</Text>
                    {delivered ? (
                      <ItemReturnTerms
                        item={item}
                        order={order}
                        settings={returnPolicyQuery.data ?? defaultMobileReturnPolicySettings}
                      />
                    ) : null}
                  </View>
                  <Text style={styles.itemTotal}>{formatMoney(item.lineTotalPaise, item.currency ?? order.currency, "en-IN")}</Text>
                </View>
                {canRate ? (
                  <Pressable
                    style={styles.rateProductButton}
                    onPress={() => router.push({ pathname: "/account/reviews/write", params: { orderItemId: item.id, productId: item.product?.slug ?? "" } })}
                  >
                    <Text style={styles.rateProductButtonText}>Rate this product</Text>
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </Section>

        <Section icon={DeliveryBox01Icon} title="Delivery">
          {order.deliveryDetail?.deliveryMode === "LOCAL_DELIVERY_PARTNER" &&
          order.deliveryDetail?.handoverPin &&
          order.deliveryStatus !== "DELIVERED" ? (
            <View style={styles.pinCard}>
              <Text style={styles.pinHeader}>DOORSTEP DELIVERY PIN</Text>
              <Text style={styles.pinValue}>{order.deliveryDetail.handoverPin}</Text>
              <Text style={styles.pinDesc}>
                Share this 4-digit code with your 1HandIndia delivery partner upon package arrival.
              </Text>
            </View>
          ) : null}
          <View style={styles.detailGrid}>
            <Detail label="Delivery status" value={formatStatus(order.deliveryDetail?.status ?? order.deliveryStatus)} />
            <Detail label="Mode" value={formatStatus(order.deliveryDetail?.deliveryMode ?? "Standard")} />
            <Detail label="Estimated" value={formatDate(order.deliveryDetail?.estimatedDeliveryDate)} />
            <Detail label="Tracking" value={firstTracking(order) ?? "Not assigned"} />
          </View>
          <View style={styles.timeline}>
            {timeline.map((event, index) => {
              const isLast = index === timeline.length - 1;
              return (
                <View key={`${event.label}-${event.createdAt ?? index}`} style={styles.timelineRow}>
                  <View style={styles.timelineDotCol}>
                    <View style={[styles.timelineDot, !isLast || order.orderStatus === "DELIVERED" || order.deliveryStatus === "DELIVERED" || order.orderStatus === "CANCELLED" ? styles.timelineDotDone : null, isLast ? styles.timelineDotActive : null]} />
                    {!isLast ? <View style={styles.timelineLine} /> : null}
                  </View>
                  <View style={styles.timelineBody}>
                    <Text style={styles.timelineTitle}>{event.label}</Text>
                    {event.note ? <Text style={styles.timelineNote}>{event.note}</Text> : null}
                    <Text style={styles.timelineDate}>{formatDateTime(event.createdAt)}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        </Section>

        <Section icon={Home01Icon} title="Delivery address">
          {address ? (
            <View>
              <Text style={styles.addressName}>{address.fullName ?? "Delivery address"}</Text>
              <Text style={styles.addressText}>{[address.line1, address.line2, address.area].filter(Boolean).join(", ")}</Text>
              <Text style={styles.addressText}>{[address.city, address.state, address.pincode].filter(Boolean).join(" - ")}</Text>
              {address.phone ? <Text style={styles.addressText}>{address.phone}</Text> : null}
            </View>
          ) : (
            <Text style={styles.helpText}>Address details are not available for this order.</Text>
          )}
        </Section>

        <Section icon={CreditCardIcon} title="Payment and total">
          <SummaryRow
            label="Subtotal"
            value={formatOrderDisplayAmount(order, order.buyerSubtotalMinor, order.subtotalPaise)}
          />
          {order.couponMerchandiseDiscountPaise ? (
            <SummaryRow
              label={`Coupon ${order.couponCode ?? ""}`.trim()}
              value={`-${formatOrderDisplayAmount(
                order,
                order.buyerCouponMerchandiseDiscountMinor,
                order.couponMerchandiseDiscountPaise,
              )}`}
            />
          ) : null}
          <SummaryRow
            label={
              order.couponShippingDiscountPaise
                ? `Delivery (${formatOrderDisplayAmount(
                    order,
                    order.buyerCouponShippingDiscountMinor,
                    order.couponShippingDiscountPaise,
                  )} saved)`
                : "Delivery"
            }
            value={order.shippingPaise ? formatOrderDisplayAmount(order, order.buyerShippingMinor, order.shippingPaise) : "FREE"}
          />
          <SummaryRow label="Platform fee" value={formatOrderDisplayAmount(order, order.buyerPlatformFeeMinor, order.platformFeePaise)} />
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Total paid</Text>
            <Text style={styles.totalValue}>{formatOrderDisplayTotal(order)}</Text>
          </View>
          {formatOrderBaseAmount(order, order.totalPaise) ? (
            <Text style={styles.helpText}>Base total: {formatOrderBaseAmount(order, order.totalPaise)}</Text>
          ) : null}
          {order.payments?.[0] ? (
            <Text style={styles.helpText}>
              {formatStatus(order.payments[0].method)} payment is {formatStatus(order.payments[0].status)}.
            </Text>
          ) : null}
          {canRetryPayment ? (
            <View style={styles.retryPaymentBox}>
              <Text style={styles.retryPaymentTitle}>Online payment pending</Text>
              <Text style={styles.helpText}>Complete the Razorpay payment to move this order to paid.</Text>
              {paymentRetryMessage ? (
                <Text style={[styles.retryPaymentMessage, paymentRetryMessage.toLowerCase().includes("success") ? styles.retryPaymentSuccess : null]}>
                  {paymentRetryMessage}
                </Text>
              ) : null}
              <Pressable
                disabled={retryPaymentMutation.isPending}
                style={[styles.primaryActionButton, retryPaymentMutation.isPending ? styles.buttonDisabled : null]}
                onPress={() => retryPaymentMutation.mutate()}
              >
                {retryPaymentMutation.isPending ? (
                  <>
                    <ActivityIndicator color={colors.surface} />
                    <Text style={styles.primaryActionButtonText}>{paymentRetryProgress ?? "Processing payment..."}</Text>
                  </>
                ) : (
                  <Text style={styles.primaryActionButtonText}>Retry online payment</Text>
                )}
              </Pressable>
            </View>
          ) : null}
          <Pressable
            style={styles.secondaryButton}
            onPress={handleDownloadInvoice}
            disabled={isGeneratingInvoice}
          >
            {isGeneratingInvoice ? (
              <ActivityIndicator color={colors.primary} size="small" />
            ) : (
              <Text style={styles.secondaryButtonText}>Download invoice</Text>
            )}
          </Pressable>
          {invoiceError ? <Text style={styles.errorText}>{invoiceError}</Text> : null}
        </Section>

        <Section icon={HeadsetIcon} title="Need help">
          <Text style={styles.helpText}>
            Support can review this order number and follow up through your selected contact channel.
          </Text>
          <Pressable style={styles.secondaryButton} onPress={() => router.push(`/account/support?orderNumber=${encodeURIComponent(order.orderNumber)}` as never)}>
            <Text style={styles.secondaryButtonText}>Contact support</Text>
          </Pressable>
        </Section>

        {delivered && returnFeatureEnabled ? (
          <Section icon={DeliveryReturn01Icon} title={returnCopy.accountEntryTitle}>
            {returnPolicyQuery.isLoading ? (
              <Text style={styles.helpText}>Checking return eligibility...</Text>
            ) : returnPolicyQuery.isError ? (
              <View style={styles.returnPolicyItem}>
                <Text style={styles.helpText}>Could not load return policy. Please try again later.</Text>
                <Pressable style={[styles.secondaryButton, { marginTop: 10 }]} onPress={() => returnPolicyQuery.refetch()}>
                  <Text style={styles.secondaryButtonText}>Retry</Text>
                </Pressable>
              </View>
            ) : returnPolicy ? (
              <>
                <Text style={styles.helpText}>Eligibility starts from the delivery date and is checked again when you submit.</Text>
                <View style={styles.returnPolicyGrid}>
                  <ReturnWindowDetail label="Refund return" state={returnPolicy.refund} />
                  <ReturnWindowDetail label="Replacement" state={returnPolicy.replacement} />
                </View>
              </>
            ) : null}
            {activeReturn ? (
              <View style={styles.returnRequestBox}>
                <Text style={styles.returnRequestTitle}>Request {activeReturn.requestNumber}</Text>
                <Text style={styles.helpText}>
                  {formatStatus(activeReturn.resolution)} request is {formatStatus(activeReturn.status)}. You can track its pickup and review updates here.
                </Text>
                <Pressable
                  accessibilityHint="Open the submitted return request"
                  accessibilityRole="button"
                  style={styles.primaryActionButton}
                  onPress={() => router.push(`/account/returns/${encodeURIComponent(activeReturn.requestNumber)}` as never)}
                >
                  <HugeiconsIcon color={colors.surface} icon={DeliveryReturn01Icon} size={19} strokeWidth={2.2} />
                  <Text style={styles.primaryActionButtonText}>View return</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <Text style={styles.helpText}>
                  {canStartReturn
                    ? returnCopy.returnOrderHelp
                    : returnUnavailableMessage(order, returnPolicy, hasAvailableReturnQuantity)}
                </Text>
                {canStartReturn ? (
                  <Pressable
                    accessibilityHint="Open the return request form for this order"
                    accessibilityRole="button"
                    style={styles.primaryActionButton}
                    onPress={() => router.push(`/orders/${encodeURIComponent(order.orderNumber)}/return` as never)}
                  >
                    <HugeiconsIcon color={colors.surface} icon={DeliveryReturn01Icon} size={19} strokeWidth={2.2} />
                    <Text style={styles.primaryActionButtonText}>{returnCopy.returnCta}</Text>
                  </Pressable>
                ) : null}
                {latestReturn ? (
                  <Pressable
                    accessibilityHint="Open the latest return request for this order"
                    accessibilityRole="button"
                    style={styles.secondaryButton}
                    onPress={() => router.push(`/account/returns/${encodeURIComponent(latestReturn.requestNumber)}` as never)}
                  >
                    <Text style={styles.secondaryButtonText}>View previous return</Text>
                  </Pressable>
                ) : null}
              </>
            )}
          </Section>
        ) : null}

        {!storePickupFinal ? (
          <View style={styles.cancelCard}>
            <Text style={styles.cancelTitle}>{canCancel ? "Cancellation available" : "Cancellation locked"}</Text>
            <Text style={styles.helpText}>
              {canCancel
                ? "You can cancel before dispatch. The backend will re-check the order before accepting it."
                : "This order has already moved into dispatch, shipment, delivery, or cancellation state."}
            </Text>
            {canCancel ? (
              <>
                <TextInput
                  multiline
                  onChangeText={setCancelNote}
                  placeholder="Cancellation note optional"
                  placeholderTextColor={colors.muted}
                  style={styles.noteInput}
                  value={cancelNote}
                />
                {cancelMutation.isError ? (
                  <Text style={styles.errorText}>{accountErrorMessage(cancelMutation.error, "Cancellation could not be completed.")}</Text>
                ) : null}
                <Pressable
                  disabled={cancelMutation.isPending}
                  style={[styles.dangerButton, cancelMutation.isPending ? styles.buttonDisabled : null]}
                  onPress={() => cancelMutation.mutate()}
                >
                  {cancelMutation.isPending ? <ActivityIndicator color={colors.surface} /> : <Text style={styles.dangerButtonText}>Cancel order</Text>}
                </Pressable>
              </>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

function Section({ children, icon, title }: { children: ReactNode; icon: IconSvgElement; title: string }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionTitleRow}>
        <HugeiconsIcon color={colors.primary} icon={icon} size={22} strokeWidth={2.1} />
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailBox}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text numberOfLines={2} style={styles.detailValue}>{value}</Text>
    </View>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.summaryRow}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={styles.summaryValue}>{value}</Text>
    </View>
  );
}

function ReturnWindowDetail({
  label,
  state,
}: {
  label: string;
  state: { windowDays: number; eligible: boolean; daysRemaining: number; deadlineAt: string | null } | null;
}) {
  if (!state) {
    return (
      <View style={styles.returnPolicyItem}>
        <Text style={styles.detailLabel}>{label}</Text>
        <Text style={styles.helpText}>Checking eligibility...</Text>
      </View>
    );
  }

  const deadline = state.deadlineAt ? formatDate(state.deadlineAt) : "Not available";
  const value =
    state.windowDays <= 0
      ? "Unavailable"
      : state.eligible
        ? `${state.daysRemaining} day${state.daysRemaining === 1 ? "" : "s"} left`
        : "Window ended";

  return (
    <View style={styles.returnPolicyItem}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.returnPolicyValue}>{value}</Text>
      <Text style={styles.returnPolicyDeadline}>
        {state.windowDays > 0 ? `${state.windowDays} days after delivery - ${deadline}` : "Disabled by marketplace policy"}
      </Text>
    </View>
  );
}

function ItemReturnTerms({
  item,
  order,
  settings,
}: {
  item: MobileOrderDetail["items"][number];
  order: MobileOrderDetail;
  settings: typeof defaultMobileReturnPolicySettings;
}) {
  const refund = itemReturnPolicyState(order, item, settings, "REFUND");
  const replacement = itemReturnPolicyState(order, item, settings, "REPLACEMENT");
  const terms = [
    refund.windowDays > 0
      ? `Refund: ${refund.windowDays} days, until ${formatDate(refund.deadlineAt)}`
      : null,
    replacement.windowDays > 0
      ? `Replacement: ${replacement.windowDays} days, until ${formatDate(replacement.deadlineAt)}`
      : null,
  ].filter(Boolean);

  return (
    <Text style={styles.itemReturnTerms}>
      {terms.length ? terms.join("\n") : "Return and replacement unavailable"}
    </Text>
  );
}

function returnUnavailableMessage(
  order: MobileOrderDetail,
  policy: ReturnType<typeof orderReturnPolicyState> | null,
  hasAvailableQuantity: boolean,
) {
  if (isDeliveredStorePickupOrder(order)) {
    return "Store pickup orders are final after pickup is marked delivered.";
  }
  if (order.paymentStatus !== "PAID" && order.paymentStatus !== "NOT_REQUIRED") {
    return "Returns become available after payment is completed or marked not required.";
  }
  if (!policy) {
    return "Return eligibility data is not available right now.";
  }
  if (!hasAvailableQuantity) {
    return "No quantity in this order is available for another return or replacement request.";
  }
  if (!policy.refund.eligible && !policy.replacement.eligible) {
    return "The return and replacement windows for this order have ended.";
  }
  return "This order is not currently eligible for a new request.";
}

function OrderProgress({ order }: { order: MobileOrderDetail }) {
  const activeIndex = orderProgressIndex(order);
  const steps: Array<{ icon: IconSvgElement; label: string; sublabel: string }> = [
    { icon: PackageIcon, label: "Placed", sublabel: formatDate(order.createdAt) },
    { icon: CreditCardIcon, label: "Processing", sublabel: activeIndex >= 1 ? "In progress" : "Pending" },
    { icon: DeliveryBox01Icon, label: "Shipped", sublabel: activeIndex >= 2 ? "On the way" : "Pending" },
    { icon: Home01Icon, label: "Delivered", sublabel: activeIndex >= 3 ? "Completed" : "Pending" },
  ];

  return (
    <View style={styles.progressCard}>
      {steps.map((step, index) => {
        const complete = activeIndex >= index;
        const cancelled = activeIndex < 0;
        return (
          <View key={step.label} style={styles.progressStep}>
            <View style={[styles.progressIcon, complete ? styles.progressIconDone : null, cancelled ? styles.progressIconMuted : null]}>
              <HugeiconsIcon color={complete ? colors.surface : colors.muted} icon={step.icon} size={18} strokeWidth={2.1} />
            </View>
            {index < steps.length - 1 ? <View style={[styles.progressLine, complete && activeIndex > index ? styles.progressLineDone : null]} /> : null}
            <Text numberOfLines={1} style={styles.progressLabel}>{step.label}</Text>
            <Text numberOfLines={1} style={styles.progressSubLabel}>{cancelled ? "Stopped" : step.sublabel}</Text>
          </View>
        );
      })}
    </View>
  );
}

function readShippingAddress(order: MobileOrderDetail) {
  const snapshot = order.shippingAddressSnapshot as Partial<{
    area: string;
    city: string;
    fullName: string;
    line1: string;
    line2: string;
    phone: string;
    pincode: string;
    state: string;
  }> | null | undefined;

  return snapshot ?? null;
}

function firstTracking(order: MobileOrderDetail) {
  return order.deliveryDetail?.trackingReference ?? order.shipments?.find((shipment) => shipment.trackingReference)?.trackingReference ?? null;
}

function buildTimeline(order: MobileOrderDetail) {
  const deliveryTimeline = order.customerDeliveryTimeline ?? [];
  if (deliveryTimeline.length) {
    return deliveryTimeline.map((event) => ({
      label: event.label ?? formatStatus(event.status ?? "Order update"),
      note: event.note,
      createdAt: event.at ?? event.createdAt ?? null,
    }));
  }

  const statusEvents = order.statusEvents ?? [];
  if (statusEvents.length) {
    return statusEvents.map((event) => ({
      label: formatStatus(event.newStatus ?? event.statusType ?? "Order update"),
      note: event.note,
      createdAt: event.createdAt,
    }));
  }

  return [{ label: formatStatus(order.orderStatus), note: "Order created.", createdAt: order.createdAt }];
}

function orderProgressIndex(order: MobileOrderDetail) {
  const orderStatus = order.orderStatus?.toUpperCase() ?? "";
  const deliveryStatus = order.deliveryStatus?.toUpperCase() ?? "";
  const deliveryDetailStatus = order.deliveryDetail?.status?.toUpperCase() ?? "";
  const combined = `${orderStatus} ${deliveryStatus} ${deliveryDetailStatus}`;

  if (combined.includes("CANCEL")) {
    return -1;
  }

  if (combined.includes("DELIVER")) {
    return 3;
  }

  if (combined.includes("SHIP") || combined.includes("DISPATCH") || combined.includes("TRANSIT") || combined.includes("OUT_FOR_DELIVERY")) {
    return 2;
  }

  if (combined.includes("PROCESS") || combined.includes("ACCEPT") || combined.includes("CONFIRM") || combined.includes("PACK")) {
    return 1;
  }

  return 0;
}

const styles = StyleSheet.create({
  content: {
    padding: 12,
    paddingBottom: 128,
  },
  centerState: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
  },
  stateText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "800",
    marginTop: 10,
  },
  heroCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 10,
    padding: 14,
    shadowColor: "#ED3500",
    shadowOffset: { height: 6, width: 0 },
    shadowOpacity: 0.04,
    shadowRadius: 16,
  },
  pinCard: {
    alignItems: "center",
    backgroundColor: "#FFF4EF",
    borderColor: "#FFD4C2",
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 12,
    padding: 14,
  },
  pinHeader: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  pinValue: {
    color: colors.primary,
    fontSize: 26,
    fontWeight: "900",
    letterSpacing: 6,
    marginVertical: 4,
  },
  pinDesc: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "600",
    textAlign: "center",
  },
  heroTop: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
  },
  heroIcon: {
    alignItems: "center",
    backgroundColor: "#FFF1EB",
    borderRadius: 999,
    height: 48,
    justifyContent: "center",
    width: 48,
  },
  heroBody: {
    flex: 1,
    minWidth: 0,
  },
  orderNumber: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: "900",
  },
  orderMeta: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "700",
    marginTop: 3,
  },
  orderTotal: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: "900",
  },
  statusRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 10,
  },
  progressCard: {
    backgroundColor: colors.secondary,
    borderColor: colors.border,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 12,
    paddingHorizontal: 8,
    paddingVertical: 12,
  },
  progressIcon: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 999,
    borderWidth: 1,
    height: 36,
    justifyContent: "center",
    marginBottom: 6,
    width: 36,
  },
  progressIconDone: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  progressIconMuted: {
    backgroundColor: "#F3F4F6",
    borderColor: colors.border,
  },
  progressLabel: {
    color: colors.ink,
    fontSize: 10,
    fontWeight: "900",
    textAlign: "center",
  },
  progressLine: {
    borderColor: colors.border,
    borderStyle: "dashed",
    borderTopWidth: 1,
    height: 1,
    left: "64%",
    position: "absolute",
    top: 17,
    width: "72%",
  },
  progressLineDone: {
    borderColor: colors.primary,
  },
  progressStep: {
    alignItems: "center",
    flex: 1,
    minWidth: 0,
    position: "relative",
  },
  progressSubLabel: {
    color: colors.muted,
    fontSize: 9,
    fontWeight: "800",
    marginTop: 3,
    textAlign: "center",
  },
  section: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 10,
    padding: 14,
    shadowColor: "#ED3500",
    shadowOffset: { height: 4, width: 0 },
    shadowOpacity: 0.03,
    shadowRadius: 12,
  },
  sectionTitleRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    marginBottom: 10,
  },
  sectionTitle: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: "900",
  },
  returnPolicyGrid: {
    flexDirection: "row",
    gap: 10,
    marginTop: 10,
  },
  returnPolicyItem: {
    backgroundColor: colors.secondary,
    borderColor: colors.border,
    borderRadius: 16,
    borderWidth: 1,
    flex: 1,
    minHeight: 90,
    padding: 10,
  },
  returnPolicyValue: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: "900",
    marginTop: 6,
  },
  returnPolicyDeadline: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: "700",
    lineHeight: 15,
    marginTop: 5,
  },
  returnRequestBox: {
    backgroundColor: "#FFF7F2",
    borderColor: "#FFD3C5",
    borderRadius: 16,
    borderWidth: 1,
    marginTop: 12,
    padding: 12,
  },
  returnRequestTitle: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: "900",
    marginBottom: 4,
  },
  itemRow: {
    backgroundColor: colors.secondary,
    borderColor: colors.border,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    padding: 10,
  },
  itemCard: {
    backgroundColor: colors.secondary,
    borderColor: colors.border,
    borderRadius: 18,
    borderWidth: 1,
    marginTop: 10,
    overflow: "hidden",
  },
  rateProductButton: {
    alignItems: "center",
    backgroundColor: colors.softSurface,
    borderColor: colors.border,
    borderTopColor: colors.border,
    borderTopWidth: 1,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 40,
  },
  rateProductButtonText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: "900",
  },
  itemImage: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    height: 60,
    width: 60,
  },
  itemBody: {
    flex: 1,
    minWidth: 0,
  },
  itemName: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: "900",
    lineHeight: 18,
  },
  itemMeta: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
    marginTop: 4,
  },
  itemReturnTerms: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: "800" as const,
    lineHeight: 16,
    marginTop: 5,
  },
  itemTotal: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: "900",
  },
  detailGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  detailBox: {
    backgroundColor: colors.secondary,
    borderColor: colors.border,
    borderRadius: 14,
    borderWidth: 1,
    minHeight: 60,
    padding: 10,
    width: "48.5%",
  },
  detailLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "800",
  },
  detailValue: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: "900",
    marginTop: 5,
  },
  timeline: {
    marginTop: 12,
  },
  timelineRow: {
    flexDirection: "row",
    gap: 10,
    paddingVertical: 8,
  },
  timelineDot: {
    backgroundColor: colors.border,
    borderRadius: 999,
    height: 10,
    marginTop: 2,
    width: 10,
  },
  timelineDotDone: {
    backgroundColor: colors.primary,
  },
  timelineDotActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
    borderWidth: 2,
    height: 12,
    width: 12,
  },
  timelineDotCol: {
    alignItems: "center",
    width: 12,
  },
  timelineLine: {
    backgroundColor: colors.border,
    flex: 1,
    marginVertical: 2,
    width: 1,
  },
  timelineBody: {
    flex: 1,
    minWidth: 0,
  },
  timelineTitle: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: "900",
  },
  timelineNote: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
    lineHeight: 18,
    marginTop: 3,
  },
  timelineDate: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "700",
    marginTop: 4,
  },
  addressName: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: "900",
  },
  addressText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
    lineHeight: 18,
    marginTop: 4,
  },
  helpText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
    lineHeight: 18,
  },
  summaryRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 6,
  },
  summaryLabel: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "800",
  },
  summaryValue: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: "900",
  },
  totalRow: {
    alignItems: "center",
    borderTopColor: colors.border,
    borderTopWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 6,
    paddingTop: 10,
  },
  totalLabel: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: "900",
  },
  totalValue: {
    color: colors.primary,
    fontSize: 20,
    fontWeight: "900",
  },
  retryPaymentBox: {
    backgroundColor: "#FFF7F3",
    borderColor: "#FFD7CA",
    borderRadius: 18,
    borderWidth: 1,
    marginTop: 10,
    padding: 10,
  },
  retryPaymentTitle: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: "900",
    marginBottom: 4,
  },
  retryPaymentMessage: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: "800",
    lineHeight: 18,
    marginTop: 8,
  },
  retryPaymentSuccess: {
    color: colors.success,
  },
  primaryActionButton: {
    alignItems: "center",
    backgroundColor: colors.primary,
    borderRadius: 999,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    marginTop: 12,
    minHeight: 46,
  },
  primaryActionButtonText: {
    color: colors.surface,
    fontSize: 13,
    fontWeight: "900",
  },
  secondaryButton: {
    alignItems: "center",
    borderColor: "#FFD7CA",
    borderRadius: 999,
    borderWidth: 1,
    marginTop: 12,
    minHeight: 44,
    justifyContent: "center",
  },
  secondaryButtonText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: "900",
  },
  cancelCard: {
    backgroundColor: "#FFF7F3",
    borderColor: "#FFD7CA",
    borderRadius: 26,
    borderWidth: 1,
    padding: 18,
    shadowColor: "#ED3500",
    shadowOffset: { height: 8, width: 0 },
    shadowOpacity: 0.035,
    shadowRadius: 20,
  },
  cancelTitle: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: "900",
    marginBottom: 5,
  },
  noteInput: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 20,
    borderWidth: 1,
    color: colors.ink,
    fontSize: 14,
    fontWeight: "700",
    marginTop: 12,
    minHeight: 78,
    paddingHorizontal: 12,
    paddingTop: 12,
    textAlignVertical: "top",
  },
  dangerButton: {
    alignItems: "center",
    backgroundColor: colors.danger,
    borderRadius: 999,
    marginTop: 12,
    minHeight: 48,
    justifyContent: "center",
  },
  dangerButtonText: {
    color: colors.surface,
    fontSize: 14,
    fontWeight: "900",
  },
  buttonDisabled: {
    backgroundColor: "#A8AFBA",
  },
  errorText: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: "800",
    lineHeight: 18,
    marginTop: 10,
  },
});
