import {
  Archive01Icon,
  ArchiveRestoreIcon,
  ArrowLeft01Icon,
  CheckmarkCircle02Icon,
  DeliveryBox01Icon,
  Edit02Icon,
  Layers01Icon,
  PackageIcon,
  SparklesIcon,
  Tag01Icon,
  TruckDeliveryIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  Dimensions,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMobileSellerAuth } from "../../../src/auth/mobile-seller-auth-context";
import {
  ConfirmDialog,
  LoadingState,
  QueryErrorState,
  Screen,
  StatusChip,
  Toast,
} from "../../../src/components/screen";
import {
  productCatalogueStatuses,
  productPrimaryImage,
  summarizeProductVariants,
} from "../../../src/features/seller/product-catalogue";
import {
  archiveSellerProduct,
  getSellerProduct,
  unarchiveSellerProduct,
  type SellerProductDeliveryMode,
} from "../../../src/features/seller/seller-api";
import { resolvePublicImageUri } from "../../../src/lib/api";
import { formatMoney } from "../../../src/lib/money";
import { colors, spacing } from "../../../src/theme";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

const DELIVERY_MODE_LABELS: Record<SellerProductDeliveryMode, { title: string; subtitle: string }> = {
  THIRD_PARTY_COURIER: {
    title: "Third-Party Courier",
    subtitle: "Automated package labels and nationwide doorstep delivery.",
  },
  LOCAL_DELIVERY_PARTNER: {
    title: "Local Delivery Partner",
    subtitle: "Nearby on-demand delivery partner dispatched to your store.",
  },
  STORE_PICKUP: {
    title: "Store Pickup",
    subtitle: "Buyer collects confirmed orders directly at your store.",
  },
  MANUAL_TRANSPORT: {
    title: "Seller Arranged Transport",
    subtitle: "Fulfilled via your own vehicles or trusted local transport.",
  },
};

type ToastState = { visible: boolean; message: string; type: "success" | "error" };

export default function ProductDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const decodedId = decodeURIComponent(id ?? "");
  const insets = useSafeAreaInsets();
  const auth = useMobileSellerAuth();
  const queryClient = useQueryClient();

  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [showArchiveDialog, setShowArchiveDialog] = useState(false);
  const [showUnarchiveDialog, setShowUnarchiveDialog] = useState(false);
  const [toast, setToast] = useState<ToastState>({ visible: false, message: "", type: "success" });

  const productQuery = useQuery({
    queryKey: ["seller-product", auth.authKey, decodedId],
    queryFn: () => getSellerProduct(auth.authHeaders, decodedId),
    enabled: auth.enabled && Boolean(decodedId),
  });

  const archiveMutation = useMutation({
    mutationFn: () => archiveSellerProduct(auth.authHeaders, decodedId),
    onSuccess: () => {
      setToast({ visible: true, message: "Product archived.", type: "success" });
      void queryClient.invalidateQueries({ queryKey: ["seller-product", auth.authKey, decodedId] });
      void queryClient.invalidateQueries({ queryKey: ["seller-products", auth.authKey] });
    },
    onError: (error) => {
      setToast({
        visible: true,
        message: error instanceof Error ? error.message : "Could not archive product.",
        type: "error",
      });
    },
  });

  const unarchiveMutation = useMutation({
    mutationFn: () => unarchiveSellerProduct(auth.authHeaders, decodedId),
    onSuccess: (updated) => {
      setToast({
        visible: true,
        message:
          updated.status === "ACTIVE"
            ? "Product unarchived and published live."
            : "Product unarchived and restored to draft.",
        type: "success",
      });
      void queryClient.invalidateQueries({ queryKey: ["seller-product", auth.authKey, decodedId] });
      void queryClient.invalidateQueries({ queryKey: ["seller-products", auth.authKey] });
    },
    onError: (error) => {
      setToast({
        visible: true,
        message: error instanceof Error ? error.message : "Could not unarchive product.",
        type: "error",
      });
    },
  });

  if (!auth.enabled || (productQuery.isLoading && !productQuery.data)) {
    return <LoadingState message="Loading product details..." />;
  }

  if (productQuery.isError || !productQuery.data) {
    return (
      <Screen scroll={false} contentContainerStyle={styles.screen}>
        <View style={styles.navBar}>
          <Pressable
            accessibilityLabel="Go back"
            accessibilityRole="button"
            onPress={() => router.back()}
            style={({ pressed }) => [styles.navButton, pressed ? styles.pressedSurface : null]}
          >
            <HugeiconsIcon icon={ArrowLeft01Icon} color={colors.ink} size={22} strokeWidth={2.2} />
          </Pressable>
          <Text style={styles.navTitle}>Product Details</Text>
          <View style={styles.navSpacer} />
        </View>
        <QueryErrorState
          title="Product not found"
          message={productQuery.error instanceof Error ? productQuery.error.message : "The requested catalogue item could not be retrieved."}
          onRetry={() => void productQuery.refetch()}
          retrying={productQuery.isFetching}
        />
      </Screen>
    );
  }

  const product = productQuery.data;
  const isArchived = product.status === "ARCHIVED";
  const summary = summarizeProductVariants(product);
  const statuses = productCatalogueStatuses(product);
  const primaryImgUrl = resolvePublicImageUri(productPrimaryImage(product));
  const images = (product.images && product.images.length > 0)
    ? product.images.map((img) => resolvePublicImageUri(img.url)).filter(Boolean) as string[]
    : primaryImgUrl ? [primaryImgUrl] : [];

  const mainVariant = product.variants?.[0];
  const attributes = (product.attributes ?? {}) as Record<string, unknown>;
  const rawHighlights = attributes.highlights;
  const highlights: string[] = Array.isArray(rawHighlights)
    ? rawHighlights.map(String).filter((h) => h.trim().length > 0)
    : [];

  const discountPercent =
    mainVariant?.mrpPaise && mainVariant.mrpPaise > mainVariant.pricePaise
      ? Math.round(((mainVariant.mrpPaise - mainVariant.pricePaise) / mainVariant.mrpPaise) * 100)
      : null;

  return (
    <Screen scroll={false} contentContainerStyle={styles.screen}>
      {/* Top App Bar with Apple-style subtle hairline */}
      <View style={styles.navBar}>
        <Pressable
          accessibilityLabel="Go back"
          accessibilityRole="button"
          onPress={() => router.back()}
          style={({ pressed }) => [styles.navButton, pressed ? styles.pressedSurface : null]}
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} color={colors.ink} size={22} strokeWidth={2.2} />
        </Pressable>
        <View style={styles.navTitleContainer}>
          <Text numberOfLines={1} style={styles.navTitle}>
            {product.name}
          </Text>
          <Text numberOfLines={1} style={styles.navSubtitle}>
            {product.category?.name ?? "Catalogue Item"}
          </Text>
        </View>
        <Pressable
          accessibilityLabel="Edit product"
          accessibilityRole="button"
          onPress={() => router.push(`/products/${encodeURIComponent(product.id)}` as Href)}
          style={({ pressed }) => [styles.editNavButton, pressed ? styles.pressedSurface : null]}
        >
          <HugeiconsIcon icon={Edit02Icon} color={colors.primary} size={18} strokeWidth={2.2} />
          <Text style={styles.editNavButtonText}>Edit</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 110 + insets.bottom }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero Visual Gallery Card */}
        <View style={styles.heroCard}>
          {images.length > 0 ? (
            <View style={styles.carouselContainer}>
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onScroll={(event) => {
                  const slide = Math.round(event.nativeEvent.contentOffset.x / (SCREEN_WIDTH - 32));
                  setActiveImageIndex(slide);
                }}
                scrollEventThrottle={16}
              >
                {images.map((uri, index) => (
                  <View key={index} style={styles.heroSlide}>
                    <Image
                      accessibilityLabel={`${product.name} photo ${index + 1}`}
                      contentFit="cover"
                      source={{ uri }}
                      style={styles.heroImage}
                      transition={150}
                    />
                  </View>
                ))}
              </ScrollView>
              {images.length > 1 ? (
                <View style={styles.paginationDots}>
                  {images.map((_, index) => (
                    <View
                      key={index}
                      style={[
                        styles.dot,
                        index === activeImageIndex ? styles.activeDot : null,
                      ]}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.noPhotoPlaceholder}>
              <View style={styles.noPhotoIconCircle}>
                <HugeiconsIcon icon={PackageIcon} color={colors.primary} size={36} strokeWidth={1.8} />
              </View>
              <Text style={styles.noPhotoTitle}>No studio photo uploaded</Text>
              <Text style={styles.noPhotoSubtitle}>
                Add high-resolution photos in Edit Product to attract more buyers.
              </Text>
            </View>
          )}
        </View>

        {/* Identity & Header Card */}
        <View style={styles.bentoSection}>
          <View style={styles.identityCard}>
            <View style={styles.identityHeaderRow}>
              <View style={styles.categoryPill}>
                <Text style={styles.categoryPillText}>
                  {product.category?.name?.toUpperCase() ?? "GENERAL CATALOGUE"}
                </Text>
              </View>
              <View style={styles.chipCluster}>
                <StatusChip label={statuses.lifecycle.label} tone={statuses.lifecycle.tone} />
                <StatusChip label={statuses.approval.label} tone={statuses.approval.tone} />
              </View>
            </View>

            <Text style={styles.productHeading}>{product.name}</Text>

            {mainVariant?.sku ? (
              <View style={styles.skuRow}>
                <Text style={styles.skuLabel}>SKU:</Text>
                <Text selectable style={styles.skuValue}>
                  {mainVariant.sku}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* Apple 2x2 Bento Telemetry Grid */}
        <View style={styles.bentoSection}>
          <Text style={styles.sectionHeaderTitle}>COMMERCIAL OVERVIEW</Text>
          <View style={styles.bentoGrid}>
            {/* Bento 1: Pricing */}
            <View style={styles.bentoCard}>
              <View style={styles.bentoHeader}>
                <View style={[styles.bentoIconBadge, { backgroundColor: "#FFF0EC" }]}>
                  <HugeiconsIcon icon={Tag01Icon} color={colors.primary} size={16} strokeWidth={2.2} />
                </View>
                <Text style={styles.bentoTag}>PRICE</Text>
              </View>
              <Text style={styles.bentoValue}>
                {summary.minPricePaise !== null
                  ? summary.maxPricePaise && summary.maxPricePaise !== summary.minPricePaise
                    ? `${formatMoney(summary.minPricePaise)} – ${formatMoney(summary.maxPricePaise)}`
                    : formatMoney(summary.minPricePaise)
                  : "Not set"}
              </Text>
              <Text style={styles.bentoNote}>
                {mainVariant?.mrpPaise
                  ? `MRP ${formatMoney(mainVariant.mrpPaise)}${discountPercent ? ` • ${discountPercent}% off` : ""}`
                  : "Net seller listing price"}
              </Text>
            </View>

            {/* Bento 2: Stock */}
            <View style={styles.bentoCard}>
              <View style={styles.bentoHeader}>
                <View style={[styles.bentoIconBadge, { backgroundColor: "#ECFDF3" }]}>
                  <HugeiconsIcon icon={PackageIcon} color="#16A34A" size={16} strokeWidth={2.2} />
                </View>
                <Text style={styles.bentoTag}>STOCK</Text>
              </View>
              <Text style={styles.bentoValue}>
                {summary.totalStock} {summary.totalStock === 1 ? "Unit" : "Units"}
              </Text>
              <Text style={[styles.bentoNote, summary.outOfStockCount > 0 ? styles.noteDanger : null]}>
                {summary.outOfStockCount > 0
                  ? "Out of stock"
                  : summary.lowStockCount > 0
                    ? `${summary.lowStockCount} low stock`
                    : "Available in warehouse"}
              </Text>
            </View>

            {/* Bento 3: Fulfilment */}
            <View style={styles.bentoCard}>
              <View style={styles.bentoHeader}>
                <View style={[styles.bentoIconBadge, { backgroundColor: "#EFF6FF" }]}>
                  <HugeiconsIcon icon={TruckDeliveryIcon} color="#2563EB" size={16} strokeWidth={2.2} />
                </View>
                <Text style={styles.bentoTag}>FULFILMENT</Text>
              </View>
              <Text style={styles.bentoValue}>
                {product.deliveryModes?.length ?? 0} Active
              </Text>
              <Text style={styles.bentoNote}>
                {product.deliveryModes?.includes("LOCAL_DELIVERY_PARTNER")
                  ? "Hyperlocal & Courier"
                  : "Configured channels"}
              </Text>
            </View>

            {/* Bento 4: Tax & HSN */}
            <View style={styles.bentoCard}>
              <View style={styles.bentoHeader}>
                <View style={[styles.bentoIconBadge, { backgroundColor: "#F5F3FF" }]}>
                  <HugeiconsIcon icon={CheckmarkCircle02Icon} color="#7C3AED" size={16} strokeWidth={2.2} />
                </View>
                <Text style={styles.bentoTag}>TAX & HSN</Text>
              </View>
              <Text style={styles.bentoValue}>
                GST {product.gstRatePercent ?? 0}%
              </Text>
              <Text selectable style={styles.bentoNote}>
                {product.hsnCode ? `HSN ${product.hsnCode}` : "HSN not assigned"}
              </Text>
            </View>
          </View>
        </View>

        {/* Variants Section */}
        {product.variants && product.variants.length > 0 ? (
          <View style={styles.bentoSection}>
            <View style={styles.sectionTitleRow}>
              <HugeiconsIcon icon={Layers01Icon} color={colors.ink} size={18} strokeWidth={2.2} />
              <Text style={styles.sectionHeaderTitle}>
                PRODUCT VARIANTS ({product.variants.length})
              </Text>
            </View>
            <View style={styles.cardContainer}>
              {product.variants.map((v, index) => (
                <View
                  key={v.id ?? index}
                  style={[
                    styles.variantItem,
                    index < (product.variants?.length ?? 0) - 1 ? styles.variantItemBorder : null,
                  ]}
                >
                  <View style={styles.variantTopRow}>
                    <View style={styles.variantNameBlock}>
                      <Text style={styles.variantName}>
                        {v.variantName || v.sku || `Variant #${index + 1}`}
                      </Text>
                      {v.sku ? (
                        <Text selectable style={styles.variantSku}>
                          SKU: {v.sku}
                        </Text>
                      ) : null}
                    </View>
                    <View style={styles.variantStockBadge}>
                      <Text
                        style={[
                          styles.variantStockText,
                          (v.stockQuantity ?? 0) <= 0
                            ? styles.stockTextDanger
                            : (v.stockQuantity ?? 0) <= 5
                              ? styles.stockTextWarning
                              : null,
                        ]}
                      >
                        {(v.stockQuantity ?? 0) <= 0 ? "Out of stock" : `${v.stockQuantity} in stock`}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.variantCommercialRow}>
                    <Text style={styles.variantPrice}>{formatMoney(v.pricePaise, v.currency ?? "INR")}</Text>
                    {v.mrpPaise && v.mrpPaise > v.pricePaise ? (
                      <Text style={styles.variantMrp}>MRP {formatMoney(v.mrpPaise, v.currency ?? "INR")}</Text>
                    ) : null}
                  </View>

                  {(v.packageWeightGrams || v.packageLengthCm || v.packageBreadthCm || v.packageHeightCm) ? (
                    <View style={styles.dimensionBox}>
                      <HugeiconsIcon icon={DeliveryBox01Icon} color={colors.muted} size={14} strokeWidth={2} />
                      <Text style={styles.dimensionText}>
                        {[
                          v.packageWeightGrams ? `${v.packageWeightGrams}g` : null,
                          (v.packageLengthCm && v.packageBreadthCm && v.packageHeightCm)
                            ? `${v.packageLengthCm} × ${v.packageBreadthCm} × ${v.packageHeightCm} cm`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" • ")}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {/* Product Highlights */}
        {highlights.length > 0 ? (
          <View style={styles.bentoSection}>
            <View style={styles.sectionTitleRow}>
              <HugeiconsIcon icon={SparklesIcon} color="#ED3500" size={18} strokeWidth={2.2} />
              <Text style={styles.sectionHeaderTitle}>KEY HIGHLIGHTS</Text>
            </View>
            <View style={styles.cardContainer}>
              {highlights.map((highlight, index) => (
                <View key={index} style={styles.highlightRow}>
                  <HugeiconsIcon icon={CheckmarkCircle02Icon} color="#16A34A" size={16} strokeWidth={2.2} />
                  <Text style={styles.highlightText}>{highlight}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {/* Product Description */}
        <View style={styles.bentoSection}>
          <Text style={styles.sectionHeaderTitle}>DESCRIPTION</Text>
          <View style={styles.cardContainer}>
            <Text style={styles.descriptionText}>
              {product.description?.trim() || "No detailed product description provided yet."}
            </Text>
          </View>
        </View>

        {/* Specifications & Template Attributes */}
        <View style={styles.bentoSection}>
          <Text style={styles.sectionHeaderTitle}>SPECIFICATIONS & TAX DETAILS</Text>
          <View style={styles.cardContainer}>
            <SpecRow label="Category" value={product.category?.name ?? "General"} />
            <SpecRow label="Tax Classification" value={product.taxClassification ?? "TAXABLE"} />
            <SpecRow label="GST Rate" value={`${product.gstRatePercent ?? 0}%`} />
            <SpecRow label="HSN / SAC Code" value={product.hsnCode ?? "Not assigned"} selectable />
            {attributes.brand ? <SpecRow label="Brand" value={String(attributes.brand)} /> : null}
            {attributes.condition ? <SpecRow label="Condition" value={String(attributes.condition)} /> : null}
            {attributes.unitOfMeasure ? <SpecRow label="Unit of Measure" value={String(attributes.unitOfMeasure)} /> : null}
            {attributes.returnEligibility ? <SpecRow label="Return Policy" value={String(attributes.returnEligibility)} /> : null}
          </View>
        </View>

        {/* Active Delivery Channels */}
        {product.deliveryModes && product.deliveryModes.length > 0 ? (
          <View style={styles.bentoSection}>
            <Text style={styles.sectionHeaderTitle}>DELIVERY & FULFILMENT CHANNELS</Text>
            <View style={styles.cardContainer}>
              {product.deliveryModes.map((mode, index) => {
                const config = DELIVERY_MODE_LABELS[mode] ?? {
                  title: mode,
                  subtitle: "Standard delivery option.",
                };
                return (
                  <View
                    key={mode}
                    style={[
                      styles.deliveryChannelRow,
                      index < (product.deliveryModes?.length ?? 0) - 1 ? styles.channelBorder : null,
                    ]}
                  >
                    <View style={styles.channelIcon}>
                      <HugeiconsIcon icon={TruckDeliveryIcon} color={colors.primary} size={18} strokeWidth={2.2} />
                    </View>
                    <View style={styles.channelTextCol}>
                      <Text style={styles.channelTitle}>{config.title}</Text>
                      <Text style={styles.channelSubtitle}>{config.subtitle}</Text>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}
      </ScrollView>

      {/* Floating Bottom Action Bar */}
      <View style={[styles.bottomBar, { paddingBottom: Math.max(spacing.md, insets.bottom) }]}>
        <Pressable
          accessibilityLabel="Edit product"
          accessibilityRole="button"
          onPress={() => router.push(`/products/${encodeURIComponent(product.id)}` as Href)}
          style={({ pressed }) => [styles.primaryEditButton, pressed ? styles.pressed : null]}
        >
          <HugeiconsIcon icon={Edit02Icon} color={colors.surface} size={18} strokeWidth={2.4} />
          <Text style={styles.primaryEditText}>Edit Product</Text>
        </Pressable>

        {isArchived ? (
          <Pressable
            accessibilityLabel="Unarchive product"
            accessibilityRole="button"
            disabled={unarchiveMutation.isPending}
            onPress={() => setShowUnarchiveDialog(true)}
            style={({ pressed }) => [
              styles.secondaryUnarchiveButton,
              unarchiveMutation.isPending ? styles.disabled : null,
              pressed ? styles.pressedSurface : null,
            ]}
          >
            {unarchiveMutation.isPending ? (
              <ActivityIndicator color="#16A34A" size="small" />
            ) : (
              <HugeiconsIcon icon={ArchiveRestoreIcon} color="#16A34A" size={18} strokeWidth={2.3} />
            )}
            <Text style={styles.unarchiveButtonText}>
              {unarchiveMutation.isPending ? "Restoring..." : "Unarchive"}
            </Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityLabel="Archive product"
            accessibilityRole="button"
            disabled={archiveMutation.isPending}
            onPress={() => setShowArchiveDialog(true)}
            style={({ pressed }) => [
              styles.secondaryArchiveButton,
              archiveMutation.isPending ? styles.disabled : null,
              pressed ? styles.pressedSurface : null,
            ]}
          >
            {archiveMutation.isPending ? (
              <ActivityIndicator color={colors.danger} size="small" />
            ) : (
              <HugeiconsIcon icon={Archive01Icon} color={colors.danger} size={18} strokeWidth={2.3} />
            )}
            <Text style={styles.archiveButtonText}>
              {archiveMutation.isPending ? "Archiving..." : "Archive"}
            </Text>
          </Pressable>
        )}
      </View>

      {/* Archive Confirmation Dialog */}
      <ConfirmDialog
        visible={showArchiveDialog}
        title="Archive product"
        message={`Archive "${product.name}"? It will be removed from storefront listings while preserving order and approval history.`}
        confirmLabel="Archive"
        onConfirm={() => {
          setShowArchiveDialog(false);
          archiveMutation.mutate();
        }}
        onCancel={() => setShowArchiveDialog(false)}
      />

      {/* Unarchive Confirmation Dialog */}
      <ConfirmDialog
        visible={showUnarchiveDialog}
        title="Unarchive product"
        message={`Unarchive "${product.name}"? It will be restored to your catalogue ${product.approvalStatus === "APPROVED" ? "and published live" : "as a draft"}.`}
        confirmLabel="Unarchive"
        onConfirm={() => {
          setShowUnarchiveDialog(false);
          unarchiveMutation.mutate();
        }}
        onCancel={() => setShowUnarchiveDialog(false)}
      />

      {/* Toast Feedback */}
      <Toast
        visible={toast.visible}
        message={toast.message}
        type={toast.type}
        onDismiss={() => setToast((current) => ({ ...current, visible: false }))}
      />
    </Screen>
  );
}

function SpecRow({ label, value, selectable }: { label: string; value: string; selectable?: boolean }) {
  return (
    <View style={styles.specRow}>
      <Text style={styles.specLabel}>{label}</Text>
      <Text selectable={selectable} style={styles.specValue}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    backgroundColor: "#F8FAFC",
    flex: 1,
  },
  navBar: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderBottomColor: "#E2E8F0",
    borderBottomWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  navButton: {
    alignItems: "center",
    borderRadius: 8,
    height: 40,
    justifyContent: "center",
    width: 40,
  },
  navTitleContainer: {
    flex: 1,
  },
  navTitle: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: "900",
  },
  navSubtitle: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "600",
  },
  navSpacer: {
    width: 40,
  },
  editNavButton: {
    alignItems: "center",
    borderColor: "#FBD5C9",
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: "row",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  editNavButtonText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: "900",
  },
  scrollContent: {
    gap: 16,
    padding: 16,
  },
  heroCard: {
    backgroundColor: colors.surface,
    borderColor: "#E2E8F0",
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
  },
  carouselContainer: {
    alignItems: "center",
  },
  heroSlide: {
    alignItems: "center",
    justifyContent: "center",
    width: SCREEN_WIDTH - 34,
  },
  heroImage: {
    backgroundColor: colors.softSurface,
    height: 260,
    width: "100%",
  },
  paginationDots: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    paddingVertical: 10,
  },
  dot: {
    backgroundColor: "#CBD5E1",
    borderRadius: 3,
    height: 6,
    width: 6,
  },
  activeDot: {
    backgroundColor: colors.primary,
    width: 18,
  },
  noPhotoPlaceholder: {
    alignItems: "center",
    backgroundColor: "#FFF9F6",
    gap: 8,
    justifyContent: "center",
    paddingVertical: 44,
  },
  noPhotoIconCircle: {
    alignItems: "center",
    backgroundColor: "#FFEFE8",
    borderRadius: 32,
    height: 64,
    justifyContent: "center",
    width: 64,
  },
  noPhotoTitle: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: "900",
  },
  noPhotoSubtitle: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "600",
    paddingHorizontal: 32,
    textAlign: "center",
  },
  bentoSection: {
    gap: 8,
  },
  sectionHeaderTitle: {
    color: "#64748B",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  sectionTitleRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
  },
  identityCard: {
    backgroundColor: colors.surface,
    borderColor: "#E2E8F0",
    borderRadius: 16,
    borderWidth: 1,
    gap: 10,
    padding: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
  },
  identityHeaderRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  categoryPill: {
    backgroundColor: "#FFF0EC",
    borderColor: "#FBD5C9",
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  categoryPillText: {
    color: colors.primary,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
  chipCluster: {
    flexDirection: "row",
    gap: 6,
  },
  productHeading: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: "900",
    lineHeight: 26,
  },
  skuRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
  },
  skuLabel: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
  },
  skuValue: {
    color: "#334155",
    fontSize: 12,
    fontWeight: "800",
  },
  bentoGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  bentoCard: {
    backgroundColor: colors.surface,
    borderColor: "#E2E8F0",
    borderRadius: 14,
    borderWidth: 1,
    flex: 1,
    gap: 6,
    minWidth: (SCREEN_WIDTH - 44) / 2,
    padding: 14,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
  },
  bentoHeader: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
  },
  bentoIconBadge: {
    alignItems: "center",
    borderRadius: 6,
    height: 24,
    justifyContent: "center",
    width: 24,
  },
  bentoTag: {
    color: "#64748B",
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  bentoValue: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: "900",
  },
  bentoNote: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "600",
  },
  noteDanger: {
    color: colors.danger,
    fontWeight: "800",
  },
  cardContainer: {
    backgroundColor: colors.surface,
    borderColor: "#E2E8F0",
    borderRadius: 14,
    borderWidth: 1,
    overflow: "hidden",
    padding: 14,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
  },
  variantItem: {
    gap: 6,
    paddingVertical: 10,
  },
  variantItemBorder: {
    borderBottomColor: "#F1F5F9",
    borderBottomWidth: 1,
  },
  variantTopRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  variantNameBlock: {
    flex: 1,
  },
  variantName: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: "900",
  },
  variantSku: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "700",
    marginTop: 2,
  },
  variantStockBadge: {
    backgroundColor: "#F8FAFC",
    borderColor: "#E2E8F0",
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  variantStockText: {
    color: "#16A34A",
    fontSize: 11,
    fontWeight: "800",
  },
  stockTextWarning: {
    color: "#D97706",
  },
  stockTextDanger: {
    color: colors.danger,
  },
  variantCommercialRow: {
    alignItems: "baseline",
    flexDirection: "row",
    gap: 8,
    marginTop: 2,
  },
  variantPrice: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: "900",
  },
  variantMrp: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "600",
    textDecorationLine: "line-through",
  },
  dimensionBox: {
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderRadius: 6,
    flexDirection: "row",
    gap: 6,
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  dimensionText: {
    color: "#475467",
    fontSize: 11,
    fontWeight: "600",
  },
  highlightRow: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 8,
    paddingVertical: 6,
  },
  highlightText: {
    color: "#334155",
    flex: 1,
    fontSize: 13,
    fontWeight: "600",
    lineHeight: 18,
  },
  descriptionText: {
    color: "#475467",
    fontSize: 13,
    fontWeight: "500",
    lineHeight: 20,
  },
  specRow: {
    alignItems: "center",
    borderBottomColor: "#F1F5F9",
    borderBottomWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 9,
  },
  specLabel: {
    color: "#64748B",
    fontSize: 12,
    fontWeight: "700",
  },
  specValue: {
    color: colors.ink,
    fontSize: 12,
    fontWeight: "800",
  },
  deliveryChannelRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    paddingVertical: 8,
  },
  channelBorder: {
    borderBottomColor: "#F1F5F9",
    borderBottomWidth: 1,
  },
  channelIcon: {
    alignItems: "center",
    backgroundColor: "#FFF0EC",
    borderRadius: 8,
    height: 32,
    justifyContent: "center",
    width: 32,
  },
  channelTextCol: {
    flex: 1,
  },
  channelTitle: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: "800",
  },
  channelSubtitle: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "500",
  },
  bottomBar: {
    backgroundColor: colors.surface,
    borderTopColor: "#E2E8F0",
    borderTopWidth: 1,
    bottom: 0,
    flexDirection: "row",
    gap: 12,
    left: 0,
    paddingHorizontal: 16,
    paddingTop: 12,
    position: "absolute",
    right: 0,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
  },
  primaryEditButton: {
    alignItems: "center",
    backgroundColor: colors.primary,
    borderRadius: 10,
    elevation: 2,
    flex: 1,
    flexDirection: "row",
    gap: 6,
    height: 48,
    justifyContent: "center",
  },
  primaryEditText: {
    color: colors.surface,
    fontSize: 14,
    fontWeight: "900",
  },
  secondaryArchiveButton: {
    alignItems: "center",
    backgroundColor: "#FEF2F2",
    borderColor: "#FEE2E2",
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    gap: 6,
    height: 48,
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  archiveButtonText: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: "900",
  },
  secondaryUnarchiveButton: {
    alignItems: "center",
    backgroundColor: "#ECFDF3",
    borderColor: "#D1FADF",
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    gap: 6,
    height: 48,
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  unarchiveButtonText: {
    color: "#16A34A",
    fontSize: 14,
    fontWeight: "900",
  },
  disabled: {
    opacity: 0.6,
  },
  pressed: {
    opacity: 0.88,
  },
  pressedSurface: {
    backgroundColor: "#F1F5F9",
  },
});
