"use client";

import Link from "next/link";
import { type ChangeEvent, FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Description, Dialog, DialogBackdrop, DialogPanel, DialogTitle } from "@headlessui/react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle,
  CheckCircle2,
  Circle,
  CircleDot,
  CreditCard,
  ExternalLink,
  FileText,
  Loader2,
  Lock,
  LogIn,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  Upload,
  Wrench,
} from "lucide-react";
import { Button, SectionHeading, StatusBadge } from "@indihub/ui";
import { useCustomerAuth } from "@/components/auth/indihub-auth-context";
import { LocationFields, type AddressLocationValue } from "@/components/locations/location-fields";
import { MapLocationPicker } from "@/components/maps/map-location-picker";
import { IndihubApiError, userFacingApiErrorMessage, type IndihubAuthHeaders } from "@/lib/api";
import {
  uploadSellerDocument,
  type SellerDocumentType,
  type SellerDocumentUploadResult,
} from "@/lib/seller-document-upload";
import {
  getSellerProfile,
  listSellerProducts,
  listSellerSubscriptionPlans,
  onboardSeller,
  updateSellerCapabilities,
  verifySellerGstin,
  discoverGstFromPan,
  type SellerBusinessType,
  type SellerCapability,
  type SellerOnboardingPayload,
  type SellerTaxRegistrationStatus,
  type SellerSubscriptionPlan,
  type VerifiedGstDetails,
  type PanDiscoveryDetails,
} from "@/lib/seller-api";
import { listSellerServices } from "@/lib/service-marketplace-api";
import { formatMoney } from "@/lib/storefront-api";
import {
  primaryCapabilityForMode,
  registrationModeFromQuery,
  sellerRegistrationPath,
  type SellerRegistrationMode,
} from "@/components/seller/seller-registration-navigation";
import { SellerInfoHint } from "@/components/seller/seller-ui";

const sellerTypes = [
  { value: "MARKETPLACE_SELLER", label: "Marketplace seller" },
  { value: "HYPERLOCAL_STORE", label: "Hyperlocal store" },
  { value: "WHOLESALE_DISTRIBUTOR", label: "Wholesale distributor" },
] as const;

const businessTypes: Array<{ value: SellerBusinessType; label: string }> = [
  { value: "INDIVIDUAL", label: "Individual / Proprietorship" },
  { value: "PROPRIETORSHIP", label: "Sole Proprietorship" },
  { value: "PARTNERSHIP", label: "Partnership" },
  { value: "LLP", label: "Limited Liability Partnership (LLP)" },
  { value: "PRIVATE_LIMITED", label: "Private Limited Company" },
  { value: "PUBLIC_LIMITED", label: "Public Limited Company" },
  { value: "OTHER", label: "Other" },
];

const verificationDocuments: Array<{
  type: SellerDocumentType;
  label: string;
  description: string;
  required: boolean;
}> = [
  {
    type: "ID_PROOF",
    label: "ID proof",
    description: "Aadhaar, passport, voter ID, driving licence, or business-authorized ID proof.",
    required: true,
  },
  {
    type: "SIGNATURE_PROOF",
    label: "Signature proof",
    description: "Signed declaration, signature image, or authorization letter.",
    required: true,
  },
  {
    type: "GST_CERTIFICATE",
    label: "GST certificate",
    description: "For GST-registered sellers. Upload your GST registration certificate.",
    required: false,
  },
  {
    type: "FSSAI_CERTIFICATE",
    label: "FSSAI certificate",
    description: "Required for food product sellers. Upload your FSSAI license or registration certificate.",
    required: false,
  },
  { type: "PAN_CARD", label: "PAN card", description: "Business or proprietor PAN proof if available.", required: false },
  {
    type: "ADDRESS_PROOF",
    label: "Address proof",
    description: "Shop, office, or pickup address proof.",
    required: true,
  },
  {
    type: "BANK_PROOF",
    label: "Bank proof",
    description: "Cancelled cheque or bank proof for payouts.",
    required: true,
  },
];

function sellerDocumentIsRequired(
  document: (typeof verificationDocuments)[number],
  taxRegistrationStatus: SellerTaxRegistrationStatus,
  isGstWaived = false,
) {
  if (document.type === "GST_CERTIFICATE") {
    if (isGstWaived || taxRegistrationStatus === "NOT_REGISTERED") {
      return false;
    }
    return true;
  }
  return document.required;
}

type SubmitState =
  | { status: "idle" }
  | { status: "success"; message: string }
  | { status: "error"; message: string };

const wizardSteps = [
  { step: 1 as const, title: "Tax & GST", subtitle: "Identity & status" },
  { step: 2 as const, title: "Store Profile", subtitle: "Store details" },
  { step: 3 as const, title: "Address", subtitle: "Pickup & coverage" },
  { step: 4 as const, title: "Documents", subtitle: "KYC & proofs" },
  { step: 5 as const, title: "Review & Plan", subtitle: "Confirm & submit" },
];

export function SellerRegistrationForm({ 
  initialMode, 
  initialPlanId 
}: { 
  initialMode?: string | null;
  initialPlanId?: string | null;
} = {}) {
  const auth = useCustomerAuth();
  const queryClient = useQueryClient();
  const [state, setState] = useState<SubmitState>({ status: "idle" });
  const requestedMode = registrationModeFromQuery(initialMode);
  const [commerceMode, setCommerceMode] = useState<SellerRegistrationMode>(requestedMode);
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [documents, setDocuments] = useState<SellerDocumentUploadResult[]>([]);
  const [selectedTaxRegistrationStatus, setSelectedTaxRegistrationStatus] =
    useState<SellerTaxRegistrationStatus>("NOT_REGISTERED");
  
  // Wizard Navigation
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [stepError, setStepError] = useState<string | null>(null);

  // Step 1: GST & Tax Gate State
  const [gstChoice, setGstChoice] = useState<"YES" | "NO" | null>(null);
  const [gstinInput, setGstinInput] = useState("");
  const [isVerifyingGst, setIsVerifyingGst] = useState(false);
  const [verifiedGstDetails, setVerifiedGstDetails] = useState<VerifiedGstDetails | null>(null);
  const [gstVerificationError, setGstVerificationError] = useState<string | null>(null);
  const [manualGstFallback, setManualGstFallback] = useState(false);
  const [isGstWaived, setIsGstWaived] = useState(false);

  // Form Fields State (shared across steps)
  const [businessLegalName, setBusinessLegalName] = useState("");
  const [panNumber, setPanNumber] = useState("");
  const [businessType, setBusinessType] = useState<SellerBusinessType | "">("");

  // PAN Discovery Modal State
  const [panDiscoveryOpen, setPanDiscoveryOpen] = useState(false);
  const [panDiscoveryInput, setPanDiscoveryInput] = useState("");
  const [isDiscoveringPan, setIsDiscoveringPan] = useState(false);
  const [panDiscoveryResult, setPanDiscoveryResult] = useState<PanDiscoveryDetails | null>(null);
  const [panDiscoveryError, setPanDiscoveryError] = useState<string | null>(null);

  // Step 2: Store Profile State
  const [storeName, setStoreName] = useState("");
  const [sellerType, setSellerType] = useState<SellerOnboardingPayload["sellerType"]>("MARKETPLACE_SELLER");
  const [businessDescription, setBusinessDescription] = useState("");
  const currentName = useMemo(() => auth.userProfile?.fullName ?? "", [auth.userProfile?.fullName]);
  const currentPhone = normalizeIndianPhone(auth.userProfile?.phone);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");

  // Step 3: Address State
  const [addressLine1, setAddressLine1] = useState("");
  const [addressLine2, setAddressLine2] = useState("");
  const [gstAddressSnapshot, setGstAddressSnapshot] = useState<{
    line1?: string;
    city?: string;
    state?: string;
    pincode?: string;
  } | null>(null);

  // Consent & Policies State
  const [consentOpen, setConsentOpen] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [sellerPolicyAccepted, setSellerPolicyAccepted] = useState(false);
  const [termsRead, setTermsRead] = useState(false);
  const [privacyRead, setPrivacyRead] = useState(false);
  const [sellerPolicyRead, setSellerPolicyRead] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (currentName && !contactName) {
      setContactName(currentName);
    }
  }, [currentName, contactName]);

  useEffect(() => {
    if (currentPhone && !contactPhone) {
      setContactPhone(currentPhone);
    }
  }, [currentPhone, contactPhone]);

  const sellerQuery = useQuery({
    queryKey: ["seller-onboarding-profile", auth.authKey],
    queryFn: () => getSellerProfile(auth.authHeaders),
    enabled: auth.enabled,
    retry: false,
  });

  const plansQuery = useQuery({
    queryKey: ["seller-subscription-plans", commerceMode],
    queryFn: () => listSellerSubscriptionPlans({ audience: primaryCapabilityForMode(commerceMode) }),
  });
  const productsQuery = useQuery({
    queryKey: ["seller-onboarding-products", auth.authKey],
    queryFn: () => listSellerProducts(auth.authHeaders, { limit: 20 }),
    enabled: auth.enabled && Boolean(sellerQuery.data) && commerceMode !== "SERVICE",
    retry: false,
  });
  const servicesQuery = useQuery({
    queryKey: ["seller-onboarding-services", auth.authKey],
    queryFn: () => listSellerServices(auth.authHeaders, { limit: 20 }),
    enabled: auth.enabled && Boolean(sellerQuery.data) && commerceMode !== "RETAIL",
    retry: false,
  });

  const onboardingMutation = useMutation({
    mutationFn: (payload: SellerOnboardingPayload) => onboardSeller(auth.authHeaders, payload),
    onSuccess: () => {
      setState({ status: "success", message: "Seller onboarding submitted for review." });
      void queryClient.invalidateQueries({ queryKey: ["seller-onboarding-profile", auth.authKey] });
      void queryClient.invalidateQueries({
        queryKey: ["seller-profile", `seller:${auth.authKey}`],
      });
    },
    onError: (error) => {
      setState({
        status: "error",
        message: userFacingApiErrorMessage(error),
      });
    },
  });

  const capabilityMutation = useMutation({
    mutationFn: (payload: { capability: SellerCapability; primaryCapability: SellerCapability }) => {
      const existingCapabilities = sellerCapabilities(sellerQuery.data);
      return updateSellerCapabilities(auth.authHeaders, {
        enabledCapabilities: [...new Set([...existingCapabilities, payload.capability])],
        primaryCapability: payload.primaryCapability,
        reason:
          payload.capability === "RETAIL"
            ? "Adding retail selling after service provider onboarding."
            : "Adding service provider capability after retail seller onboarding.",
      });
    },
    onSuccess: async () => {
      setState({ status: "success", message: "Seller capability updated. New listings still follow normal verification." });
      await queryClient.invalidateQueries({ queryKey: ["seller-onboarding-profile", auth.authKey] });
      await queryClient.invalidateQueries({ queryKey: ["seller-profile", `seller:${auth.authKey}`] });
    },
    onError: (error) => {
      setState({
        status: "error",
        message: userFacingApiErrorMessage(error),
      });
    },
  });

  const currentEmail = auth.userProfile?.email;
  const existingSeller = sellerQuery.data;
  const existingDocuments = existingSeller?.documents ?? [];
  const selectedDocuments = documents;
  const allDocuments = [...existingDocuments, ...selectedDocuments];
  const idVerified = hasChecklistDocumentType(allDocuments, ["ID_PROOF"]);
  const signatureVerified = hasChecklistDocumentType(allDocuments, ["SIGNATURE_PROOF"]);
  const productListingCreated = Boolean(productsQuery.data?.total);
  const serviceListingCreated = Boolean(servicesQuery.data?.total);
  const stockAdded = Boolean(
    productsQuery.data?.items.some((product) =>
      product.variants?.some((variant) => (variant.stockQuantity ?? 0) > 0),
    ),
  );
  const onboardingStatus = {
    emailVerified: Boolean(currentEmail),
    idVerified,
    signatureVerified,
    displayNameReady: Boolean(existingSeller?.storeName?.trim() || storeName.trim()),
    pickupAddressReady: isPickupAddressReady(existingSeller?.addresses?.[0]) || Boolean(addressLine1.trim()),
    productListingCreated,
    serviceListingCreated,
    stockAdded,
  };
  const expectedMissingSeller =
    sellerQuery.error instanceof IndihubApiError && [403, 404].includes(sellerQuery.error.status);
  const plans = plansQuery.data?.items ?? [];
  const validInitialPlanId = useMemo(() => plans.find(p => p.id === initialPlanId)?.id, [plans, initialPlanId]);
  
  const defaultPlanId =
    validInitialPlanId ??
    plansQuery.data?.defaultPlanId ??
    plans.find((plan) => plan.isDefault)?.id ??
    plans[0]?.id ??
    "";
  const primaryCapability = primaryCapabilityForMode(commerceMode);
  const primaryLabel = registrationModeLabel(commerceMode).toLowerCase();

  useEffect(() => {
    if (!selectedPlanId && defaultPlanId) {
      setSelectedPlanId(defaultPlanId);
    }
  }, [defaultPlanId, selectedPlanId]);

  useEffect(() => {
    setSelectedPlanId(defaultPlanId);
  }, [commerceMode, defaultPlanId]);

  useEffect(() => {
    setCommerceMode(requestedMode);
  }, [requestedMode]);

  // GST Verification Handler
  async function handleVerifyGstin(targetGstin?: string) {
    const rawGstin = (targetGstin ?? gstinInput).trim().toUpperCase();
    if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(rawGstin)) {
      setGstVerificationError("Please enter a valid 15-character Indian GSTIN (e.g. 29AAJCC6663M1ZA).");
      return;
    }

    setIsVerifyingGst(true);
    setGstVerificationError(null);

    try {
      const res = await verifySellerGstin(auth.authHeaders, { gstin: rawGstin });
      if (res.verified) {
        setVerifiedGstDetails(res);
        setIsGstWaived(true);
        setManualGstFallback(false);
        setGstinInput(res.gstin || rawGstin);

        if (res.legalName) setBusinessLegalName(res.legalName);
        if (res.pan) setPanNumber(res.pan);
        if (res.businessType) setBusinessType(res.businessType);
        if (res.taxRegistrationStatus) setSelectedTaxRegistrationStatus(res.taxRegistrationStatus);

        if (!storeName.trim() && res.tradeName) {
          setStoreName(res.tradeName);
        }

        if (res.address) {
          setGstAddressSnapshot({
            line1: res.address.line1,
            city: res.address.city,
            state: res.address.state,
            pincode: res.address.pincode,
          });
        }
      } else {
        setGstVerificationError(
          res.message || res.reason || "GST verification failed. Please verify the GSTIN and retry."
        );
      }
    } catch (err) {
      setGstVerificationError(userFacingApiErrorMessage(err));
    } finally {
      setIsVerifyingGst(false);
    }
  }

  // PAN Discovery Handler
  async function handleDiscoverPan() {
    const rawPan = panDiscoveryInput.trim().toUpperCase();
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(rawPan)) {
      setPanDiscoveryError("Please enter a valid 10-character Indian PAN (e.g. ABCDE1234F).");
      return;
    }

    setIsDiscoveringPan(true);
    setPanDiscoveryError(null);

    try {
      const res = await discoverGstFromPan(auth.authHeaders, { pan: rawPan });
      setPanDiscoveryResult(res);
      if (!res.verified || !res.gstinList?.length) {
        setPanDiscoveryError(res.message || "No registered GSTINs found for this PAN.");
      }
    } catch (err) {
      setPanDiscoveryError(userFacingApiErrorMessage(err));
    } finally {
      setIsDiscoveringPan(false);
    }
  }

  function handleSelectDiscoveredGstin(gstin: string) {
    setGstinInput(gstin);
    setPanDiscoveryOpen(false);
    void handleVerifyGstin(gstin);
  }

  function copyGstAddressToFields() {
    if (!gstAddressSnapshot) return;
    if (gstAddressSnapshot.line1) setAddressLine1(gstAddressSnapshot.line1);
  }

  // Step Validation & Progression
  function validateCurrentStep(): boolean {
    setStepError(null);

    if (currentStep === 1) {
      if (!gstChoice) {
        setStepError("Please select whether your business is GST registered or exempt.");
        return false;
      }
      if (gstChoice === "YES") {
        if (!verifiedGstDetails?.verified && !manualGstFallback) {
          setStepError("Please verify your GSTIN with the GST portal, or switch to manual fallback.");
          return false;
        }
        if (manualGstFallback) {
          const raw = gstinInput.trim().toUpperCase();
          if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(raw)) {
            setStepError("Please enter a valid 15-character GSTIN.");
            return false;
          }
          if (!businessLegalName.trim()) {
            setStepError("Please enter your registered business legal name.");
            return false;
          }
        }
      } else {
        if (!businessType) {
          setStepError("Please select your business legal type (e.g. Individual / Sole Proprietorship).");
          return false;
        }
        if (panNumber.trim() && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(panNumber.trim().toUpperCase())) {
          setStepError("Please enter a valid 10-character Indian PAN (e.g. ABCDE1234F).");
          return false;
        }
      }
      return true;
    }

    if (currentStep === 2) {
      if (!storeName.trim() || storeName.trim().length < 2) {
        setStepError("Please enter a valid store name (at least 2 characters).");
        return false;
      }
      if (!contactName.trim()) {
        setStepError("Please provide a contact person name.");
        return false;
      }
      if (!contactPhone.trim() || !/^[6-9]\d{9}$/.test(contactPhone.replace(/\D/g, "").slice(-10))) {
        setStepError("Please enter a valid 10-digit Indian mobile number for store contact.");
        return false;
      }
      return true;
    }

    if (currentStep === 3) {
      if (!addressLine1.trim()) {
        setStepError("Address line 1 is required for pickup and fulfilment.");
        return false;
      }
      return true;
    }

    if (currentStep === 4) {
      const missingRequired = verificationDocuments
        .filter((definition) =>
          sellerDocumentIsRequired(definition, selectedTaxRegistrationStatus, isGstWaived),
        )
        .filter((definition) => !documents.some((document) => document.documentType === definition.type));

      if (missingRequired.length) {
        setStepError(
          `Upload the required verification documents before continuing: ${missingRequired
            .map((definition) => definition.label)
            .join(", ")}.`,
        );
        return false;
      }
      return true;
    }

    return true;
  }

  function goToNextStep() {
    if (validateCurrentStep()) {
      setCurrentStep((prev) => Math.min(5, prev + 1) as 1 | 2 | 3 | 4 | 5);
      setStepError(null);
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    }
  }

  function goToPreviousStep() {
    setCurrentStep((prev) => Math.max(1, prev - 1) as 1 | 2 | 3 | 4 | 5);
    setStepError(null);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState({ status: "idle" });

    if (onboardingMutation.isPending) {
      return;
    }

    if (!validateCurrentStep()) {
      return;
    }

    setTermsAccepted(false);
    setPrivacyAccepted(false);
    setSellerPolicyAccepted(false);
    setConsentOpen(true);
  }

  function submitOnboarding(form: FormData) {
    const line2 = optionalFormValue(form, "line2") || addressLine2.trim() || undefined;
    const area = optionalFormValue(form, "area");
    const businessDesc = optionalFormValue(form, "businessDescription") || businessDescription.trim() || undefined;
    const legalName = optionalFormValue(form, "businessLegalName") || businessLegalName.trim() || undefined;
    const resolvedType = (optionalFormValue(form, "businessType") || businessType || undefined) as SellerBusinessType | undefined;
    const taxStatus = selectedTaxRegistrationStatus;
    const gstNum = gstChoice === "YES" ? (optionalFormValue(form, "gstNumber")?.toUpperCase() || gstinInput.trim().toUpperCase() || undefined) : undefined;
    const panNum = optionalFormValue(form, "panNumber")?.toUpperCase() || panNumber.trim().toUpperCase() || undefined;
    const subscriptionPlanId = optionalFormValue(form, "subscriptionPlanId") || selectedPlanId || undefined;
    const coordinates = nullableCoordinatePair(form);
    const locationSource = nullableFormValue(form, "locationSource") as SellerOnboardingPayload["address"]["locationSource"];
    const accuracyMeters = nullableNumberValue(form, "accuracyMeters");
    const locationConfidenceScore = nullableNumberValue(form, "locationConfidenceScore");

    const finalSellerType =
      commerceMode === "SERVICE"
        ? "SERVICE_PROVIDER"
        : (formValue(form, "sellerType") as SellerOnboardingPayload["sellerType"]) || sellerType;

    onboardingMutation.mutate({
      sellerType: finalSellerType,
      primaryCapability,
      enabledCapabilities: enabledCapabilitiesForMode(commerceMode),
      storeName: formValue(form, "storeName") || storeName.trim(),
      ...(legalName ? { businessLegalName: legalName } : {}),
      ...(resolvedType ? { businessType: resolvedType } : {}),
      taxRegistrationStatus: taxStatus,
      ...(taxStatus !== "NOT_REGISTERED" && gstNum ? { gstNumber: gstNum } : {}),
      ...(panNum ? { panNumber: panNum } : {}),
      ...(isGstWaived && verifiedGstDetails?.verificationReference
        ? {
            gstVerificationReference: verifiedGstDetails.verificationReference,
            gstVerificationIdempotencyKey: verifiedGstDetails.idempotencyKey,
          }
        : {}),
      contactName: formValue(form, "contactName") || contactName.trim(),
      contactPhone: formValue(form, "contactPhone") || contactPhone.trim(),
      ...(businessDesc ? { businessDescription: businessDesc } : {}),
      ...(subscriptionPlanId ? { subscriptionPlanId } : {}),
      ...(documents.length
        ? {
            documents: documents.map((document) => ({
              documentType: document.documentType,
              fileUrl: document.fileUrl,
            })),
          }
        : {}),
      address: {
        line1: formValue(form, "line1") || addressLine1.trim(),
        ...(line2 ? { line2 } : {}),
        ...(area ? { area } : {}),
        city: formValue(form, "city"),
        state: formValue(form, "state"),
        pincode: formValue(form, "pincode"),
        country: formValue(form, "country") || "India",
        countryCode: formValue(form, "countryCode") || "IN",
        stateCode: formValue(form, "stateCode"),
        cityCode: formValue(form, "cityCode"),
        localAreaCode: optionalFormValue(form, "localAreaCode"),
        ...coordinates,
        locationSource,
        accuracyMeters,
        locationConfidenceScore,
      },
    });
  }

  function confirmPolicyConsent() {
    if (
      !termsAccepted ||
      !privacyAccepted ||
      !sellerPolicyAccepted ||
      !formRef.current ||
      onboardingMutation.isPending
    ) {
      return;
    }

    setConsentOpen(false);
    submitOnboarding(new FormData(formRef.current));
  }

  if (!auth.enabled) {
    return (
      <SellerSignInGate
        status={auth.status}
        error={auth.error}
        onRetry={auth.refresh}
        returnPath={sellerRegistrationPath(initialMode, initialPlanId)}
      />
    );
  }

  if (sellerQuery.isLoading) {
    return <LoadingPanel />;
  }

  if (sellerQuery.data) {
    const enabledCapabilities = sellerCapabilities(sellerQuery.data);
    const canAddRetail = !enabledCapabilities.includes("RETAIL");
    const canAddService = !enabledCapabilities.includes("SERVICE");

    return (
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="rounded-lg border border-[#BFEAD9] bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex items-start gap-3">
              <span className="grid h-11 w-11 place-items-center rounded-md bg-[#E9F7F1] text-[#0F8A5F]">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-xl font-black text-[#1F2933]">
                  Seller onboarding already submitted
                </h2>
                <p className="mt-2 text-sm leading-6 text-[#667085]">
                  {sellerQuery.data.storeName} is connected to this account. You can continue to
                  seller center while approval and catalogue controls are handled from the seller
                  dashboard.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <StatusBadge
                    tone={sellerQuery.data.approvalStatus === "APPROVED" ? "success" : "warning"}
                  >
                    {sellerQuery.data.approvalStatus?.replace(/_/g, " ") ?? "Pending approval"}
                  </StatusBadge>
                  {enabledCapabilities.map((capability) => (
                    <StatusBadge key={capability} tone={capability === "SERVICE" ? "info" : "neutral"}>
                      {capability.toLowerCase()} enabled
                    </StatusBadge>
                  ))}
                  {sellerQuery.data.subscriptionPlan ? (
                    <StatusBadge tone="info">{sellerQuery.data.subscriptionPlan.name}</StatusBadge>
                  ) : null}
                </div>
                {(canAddRetail || canAddService || state.status !== "idle") ? (
                  <div className="mt-4 grid gap-3 rounded-md border border-[#D9E2EA] bg-[#F8FAFC] p-3">
                    {canAddRetail ? (
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="text-sm font-black text-[#1F2933]">Add retail selling</p>
                          <p className="mt-1 text-xs font-semibold leading-5 text-[#667085]">
                            Convert this service provider account into a seller account with product catalogue access.
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          disabled={capabilityMutation.isPending}
                          onClick={() => capabilityMutation.mutate({ capability: "RETAIL", primaryCapability: "RETAIL" })}
                        >
                          <Store className="h-4 w-4" aria-hidden="true" />
                          Add retail
                        </Button>
                      </div>
                    ) : null}
                    {canAddService ? (
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="text-sm font-black text-[#1F2933]">Add service provider capability</p>
                          <p className="mt-1 text-xs font-semibold leading-5 text-[#667085]">
                            Enable service listings, quote requests, bookings, and service workflow access.
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={capabilityMutation.isPending}
                          onClick={() => capabilityMutation.mutate({ capability: "SERVICE", primaryCapability: sellerQuery.data.primaryCapability ?? "RETAIL" })}
                        >
                          <Wrench className="h-4 w-4" aria-hidden="true" />
                          Add services
                        </Button>
                      </div>
                    ) : null}
                    {state.status === "success" ? <StatusBadge tone="success">{state.message}</StatusBadge> : null}
                    {state.status === "error" ? <StatusBadge tone="danger">{state.message}</StatusBadge> : null}
                  </div>
                ) : null}
              </div>
            </div>
            <Button asChild>
              <Link href="/seller">
                Open seller center <ArrowRight size={16} />
              </Link>
            </Button>
          </div>
        </div>
        <OnboardingCompletionStatus status={onboardingStatus} commerceMode={primarySellerCapability(sellerQuery.data)} />
      </div>
    );
  }

  if (sellerQuery.error && !expectedMissingSeller) {
    return (
      <div className="rounded-lg border border-[#F5B7B7] bg-[#FDECEC] p-5 text-sm font-semibold text-[#8A1F1F]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span>
            {userFacingApiErrorMessage(sellerQuery.error)}
          </span>
          <Button type="button" variant="outline" onClick={() => void sellerQuery.refetch()}>
            <RefreshCw size={16} /> Retry
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <form ref={formRef} onSubmit={onSubmit} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
        <div className="order-2 grid gap-6 xl:order-1">
          {/* Top Wizard Stepper Navigation */}
          <div className="overflow-hidden rounded-2xl border border-[#E1E6EB] bg-white shadow-sm">
            <div className="h-1 bg-[#ED3500]" />
            <div className="p-4 sm:p-5">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {wizardSteps.map((s) => {
                  const isActive = currentStep === s.step;
                  const isCompleted = s.step < currentStep;
                  return (
                    <button
                      key={s.step}
                      type="button"
                      onClick={() => {
                        if (s.step < currentStep) {
                          setCurrentStep(s.step);
                          setStepError(null);
                        }
                      }}
                      disabled={s.step > currentStep}
                      className={`flex items-center gap-2 rounded-xl p-2.5 text-left transition ${
                        isActive
                          ? "bg-[#FFF0EC] ring-1 ring-[#ED3500]"
                          : isCompleted
                          ? "bg-[#F3FCF7] text-[#0F8A5F] hover:bg-[#E9F8F0] cursor-pointer"
                          : "bg-[#F8FAFC] text-[#94A3B8] opacity-60 cursor-not-allowed"
                      }`}
                    >
                      <span
                        className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-black ${
                          isActive
                            ? "bg-[#ED3500] text-white"
                            : isCompleted
                            ? "bg-[#0F8A5F] text-white"
                            : "bg-[#E2E8F0] text-[#64748B]"
                        }`}
                      >
                        {isCompleted ? <Check className="h-4 w-4" /> : s.step}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={`truncate text-xs font-black leading-tight ${isActive ? "text-[#ED3500]" : isCompleted ? "text-[#0F8A5F]" : "text-[#475467]"}`}>
                          {s.title}
                        </p>
                        <p className="truncate text-[10px] font-semibold text-[#64748B]">
                          {s.subtitle}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* STEP 1: GST & TAX REGISTRATION GATE */}
          {currentStep === 1 ? (
            <section className="rounded-2xl border border-[#E1E6EB] bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#FFF0EC] text-base font-black text-[#ED3500]">
                  1
                </span>
                <SectionHeading
                  title="Tax & Business Registration"
                  description="Choose whether your business is GST-registered or eligible for exemption. Automated verification locks statutory details and waives document upload."
                />
              </div>

              {/* Selling Capability / Category Mode */}
              <div className="mt-6 border-t border-[#EEF1F4] pt-5">
                <p className="text-xs font-black uppercase tracking-[0.14em] text-[#ED3500]">Selling Mode</p>
                <div className="mt-3 grid gap-3 md:grid-cols-3">
                  {[
                    { value: "RETAIL" as const, title: "Retail products", description: "Standard physical goods, catalogue, inventory & order shipping.", icon: Store },
                    { value: "SERVICE" as const, title: "Service provider", description: "Repairs, installations, consultation, on-demand local visits.", icon: Wrench },
                    { value: "BOTH" as const, title: "Retail + services", description: "One business profile for products and service appointments together.", icon: Sparkles },
                  ].map((option) => {
                    const Icon = option.icon;
                    const active = commerceMode === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setCommerceMode(option.value)}
                        className={`rounded-xl border p-3.5 text-left transition ${
                          active ? "border-[#ED3500] bg-[#FFF7F4] shadow-sm" : "border-[#DCE3E8] bg-white hover:border-[#ED3500]/50"
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <span className={`grid h-8 w-8 place-items-center rounded-lg ${active ? "bg-[#ED3500] text-white" : "bg-[#EEF3F6] text-[#123A5A]"}`}>
                            <Icon className="h-4 w-4" />
                          </span>
                          <span className="text-sm font-black text-[#1F2933]">{option.title}</span>
                        </span>
                        <p className="mt-2 text-xs leading-5 text-[#667085]">{option.description}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* GST GATE QUESTION */}
              <div className="mt-7 border-t border-[#EEF1F4] pt-5">
                <div className="flex items-center gap-2">
                  <Building2 className="h-5 w-5 text-[#ED3500]" />
                  <h3 className="text-sm font-black text-[#1F2933]">
                    Is your business GST registered? <span className="text-[#ED3500]">*</span>
                  </h3>
                </div>
                <p className="mt-1 text-xs font-semibold leading-5 text-[#667085]">
                  Select &quot;Yes&quot; if you have a 15-digit GSTIN. For micro-sellers, artisans, or businesses below turnover limits (₹20L/₹40L), GST is optional.
                </p>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      setGstChoice("YES");
                      setSelectedTaxRegistrationStatus("GST_REGISTERED");
                      setStepError(null);
                    }}
                    className={`rounded-xl border p-4 text-left transition ${
                      gstChoice === "YES"
                        ? "border-[#ED3500] bg-[#FFF7F4] ring-1 ring-[#ED3500]"
                        : "border-[#DCE3E8] bg-white hover:border-[#ED3500]/40"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-black text-[#1F2933]">Yes, I have a GSTIN</span>
                      <span className={`grid h-5 w-5 place-items-center rounded-full border ${gstChoice === "YES" ? "border-[#ED3500] bg-[#ED3500] text-white" : "border-[#CBD5E1]"}`}>
                        {gstChoice === "YES" ? <Check className="h-3 w-3" /> : null}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs font-semibold text-[#667085]">
                      Recommended for manufacturers, distributors, and standard product retailers.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setGstChoice("NO");
                      setSelectedTaxRegistrationStatus("NOT_REGISTERED");
                      setVerifiedGstDetails(null);
                      setIsGstWaived(false);
                      setGstinInput("");
                      setStepError(null);
                    }}
                    className={`rounded-xl border p-4 text-left transition ${
                      gstChoice === "NO"
                        ? "border-[#ED3500] bg-[#FFF7F4] ring-1 ring-[#ED3500]"
                        : "border-[#DCE3E8] bg-white hover:border-[#ED3500]/40"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-black text-[#1F2933]">No / GST is Optional</span>
                      <span className={`grid h-5 w-5 place-items-center rounded-full border ${gstChoice === "NO" ? "border-[#ED3500] bg-[#ED3500] text-white" : "border-[#CBD5E1]"}`}>
                        {gstChoice === "NO" ? <Check className="h-3 w-3" /> : null}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs font-semibold text-[#667085]">
                      For micro-sellers, artisans, turnover &lt; ₹20L/₹40L, and exempt service providers.
                    </p>
                  </button>
                </div>
              </div>

              {/* GST REGISTERED FLOW */}
              {gstChoice === "YES" ? (
                <div className="mt-6 rounded-2xl border border-[#ED3500]/20 bg-[#FFFBF9] p-4 sm:p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-black text-[#1F2933]">Automated GSTIN Verification</p>
                      <p className="text-xs font-semibold text-[#667085]">
                        Instant verification via Government GST Portal. Auto-locks your business legal name and waives PDF certificate upload.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPanDiscoveryOpen(true);
                        setPanDiscoveryError(null);
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#ED3500] hover:underline"
                    >
                      <Search className="h-3.5 w-3.5" /> Find GSTIN by PAN
                    </button>
                  </div>

                  <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
                    <input
                      type="text"
                      maxLength={15}
                      value={gstinInput}
                      onChange={(e) => {
                        setGstinInput(e.target.value.toUpperCase());
                        setGstVerificationError(null);
                      }}
                      placeholder="Enter 15-digit GSTIN (e.g. 29AAJCC6663M1ZA)"
                      className="h-11 flex-1 rounded-lg border border-[#D9E2EA] bg-white px-3.5 font-mono text-sm uppercase font-bold outline-none focus:border-[#ED3500]"
                    />
                    <Button
                      type="button"
                      disabled={isVerifyingGst || gstinInput.trim().length !== 15}
                      onClick={() => void handleVerifyGstin()}
                      className="h-11 shrink-0"
                    >
                      {isVerifyingGst ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                      {isVerifyingGst ? "Verifying..." : "Verify GSTIN"}
                    </Button>
                  </div>

                  {gstVerificationError ? (
                    <div className="mt-3 rounded-lg border border-[#F5B7B7] bg-[#FDECEC] p-3 text-xs font-semibold text-[#8A1F1F]">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2">
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B42318]" />
                          <span>{gstVerificationError}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setManualGstFallback(true)}
                          className="shrink-0 font-bold underline"
                        >
                          Use manual entry
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {/* VERIFIED DETAILS CARD */}
                  {verifiedGstDetails?.verified ? (
                    <div className="mt-4 rounded-xl border border-[#B8E5CE] bg-[#F0FDF6] p-4 text-xs">
                      <div className="flex items-center justify-between border-b border-[#D1F2DF] pb-2.5">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="h-4 w-4 text-[#0F8A5F]" />
                          <span className="font-black text-[#0F8A5F]">Active GSTIN Verified (Bulkpe Engine)</span>
                        </div>
                        <span className="rounded-full bg-[#D1F2DF] px-2.5 py-0.5 text-[10px] font-black uppercase text-[#0F8A5F]">
                          Certificate Waived
                        </span>
                      </div>
                      <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <div>
                          <span className="text-[#667085]">Legal Business Name:</span>
                          <p className="font-black text-[#1F2933]">{businessLegalName || "—"}</p>
                        </div>
                        <div>
                          <span className="text-[#667085]">Trade Name:</span>
                          <p className="font-bold text-[#1F2933]">{verifiedGstDetails.tradeName || "—"}</p>
                        </div>
                        <div>
                          <span className="text-[#667085]">Linked PAN:</span>
                          <p className="font-mono font-bold text-[#1F2933]">{panNumber || "—"}</p>
                        </div>
                        <div>
                          <span className="text-[#667085]">Entity Type:</span>
                          <p className="font-bold text-[#1F2933]">{businessType || "Verified Legal Entity"}</p>
                        </div>
                      </div>
                      {verifiedGstDetails.address?.line1 ? (
                        <div className="mt-2.5 border-t border-[#D1F2DF] pt-2 text-[#526271]">
                          <span className="font-bold text-[#0F8A5F]">Registered Address: </span>
                          {verifiedGstDetails.address.line1}, {verifiedGstDetails.address.city}, {verifiedGstDetails.address.state} - {verifiedGstDetails.address.pincode}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {/* MANUAL FALLBACK FORM */}
                  {manualGstFallback && !verifiedGstDetails?.verified ? (
                    <div className="mt-4 rounded-xl border border-[#FEDF89] bg-[#FFFAEB] p-4">
                      <p className="text-xs font-black text-[#B54708]">
                        Manual GST Entry Fallback Active
                      </p>
                      <p className="mt-1 text-xs text-[#7A2E0E]">
                        Automated verification bypassed. Please enter statutory details manually and upload your GST certificate in Step 4.
                      </p>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <Field
                          label="Business Legal Name"
                          name="businessLegalName"
                          placeholder="Name as registered on GST"
                          defaultValue={businessLegalName}
                        />
                        <div className="space-y-2">
                          <label className="block text-sm font-bold text-[#1F2933]">Business Type</label>
                          <select
                            name="businessType"
                            value={businessType}
                            onChange={(e) => setBusinessType(e.target.value as SellerBusinessType)}
                            className="h-11 w-full rounded-md border border-[#E5E7EB] bg-white px-3 text-sm outline-none focus:border-[#ED3500]"
                          >
                            <option value="">Select constitution</option>
                            {businessTypes.map((type) => (
                              <option key={type.value} value={type.value}>{type.label}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* NON-GST EXEMPT FLOW */}
              {gstChoice === "NO" ? (
                <div className="mt-6 rounded-2xl border border-[#B8E5CE] bg-[#F6FEF9] p-4 sm:p-5">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#0F8A5F]" />
                    <div>
                      <p className="text-sm font-black text-[#0F8A5F]">Non-GST Seller Registration Mode</p>
                      <p className="mt-1 text-xs leading-5 text-[#526271]">
                        You can sell without a GST number within statutory limits. You will not collect GST on products. Please provide your business identity details below.
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <label className="block text-sm font-bold text-[#1F2933]">
                        Business Legal Constitution <span className="text-[#ED3500]">*</span>
                      </label>
                      <select
                        name="businessType"
                        value={businessType}
                        onChange={(e) => setBusinessType(e.target.value as SellerBusinessType)}
                        required
                        className="h-11 w-full rounded-md border border-[#E5E7EB] bg-white px-3 text-sm outline-none focus:border-[#ED3500]"
                      >
                        <option value="">Select business type</option>
                        {businessTypes.map((type) => (
                          <option key={type.value} value={type.value}>{type.label}</option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-sm font-bold text-[#1F2933]">
                        PAN Number (Proprietor / Entity)
                      </label>
                      <input
                        type="text"
                        maxLength={10}
                        name="panNumber"
                        value={panNumber}
                        onChange={(e) => setPanNumber(e.target.value.toUpperCase())}
                        placeholder="ABCDE1234F"
                        className="h-11 w-full rounded-md border border-[#E5E7EB] bg-white px-3 font-mono text-sm uppercase outline-none focus:border-[#ED3500]"
                      />
                      <p className="text-[11px] text-[#667085]">Recommended for payout KYC and identity checks.</p>
                    </div>

                    <div className="sm:col-span-2">
                      <Field
                        label="Business / Proprietor Legal Name"
                        name="businessLegalName"
                        placeholder="Full legal name of business or owner"
                        defaultValue={businessLegalName}
                      />
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Step Error Notice */}
              {stepError ? (
                <div className="mt-5 rounded-lg border border-[#F5B7B7] bg-[#FDECEC] p-3.5 text-xs font-bold text-[#8A1F1F]">
                  {stepError}
                </div>
              ) : null}

              {/* Navigation Bar */}
              <div className="mt-7 flex justify-end border-t border-[#EEF1F4] pt-5">
                <Button type="button" onClick={goToNextStep} className="gap-2">
                  Continue to Store Profile <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </section>
          ) : null}

          {/* STEP 2: STORE PROFILE & DETAILS */}
          {currentStep === 2 ? (
            <section className="rounded-2xl border border-[#E1E6EB] bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#FFF0EC] text-base font-black text-[#ED3500]">
                  2
                </span>
                <SectionHeading
                  title="Store Profile & Details"
                  description="Add the public store name, seller type, and primary contact details for buyer orders and communications."
                />
              </div>

              <div className="mt-6 grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <label className="block text-sm font-bold text-[#1F2933]">
                    Store Name <span className="text-[#ED3500]">*</span>
                  </label>
                  <input
                    type="text"
                    name="storeName"
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    required
                    placeholder="e.g. Kaveri Handicrafts"
                    className="h-11 w-full rounded-md border border-[#E5E7EB] bg-white px-3 text-sm outline-none focus:border-[#ED3500]"
                  />
                </div>

                {!isServiceOnlyMode(commerceMode) ? (
                  <div className="space-y-2">
                    <label className="block text-sm font-bold text-[#1F2933]">Seller Type</label>
                    <select
                      name="sellerType"
                      value={sellerType}
                      onChange={(e) => setSellerType(e.target.value as SellerOnboardingPayload["sellerType"])}
                      className="h-11 w-full rounded-md border border-[#E5E7EB] bg-white px-3 text-sm outline-none focus:border-[#ED3500]"
                    >
                      {sellerTypes.map((type) => (
                        <option key={type.value} value={type.value}>{type.label}</option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="rounded-md border border-[#D9E2EA] bg-[#F8FAFC] p-3">
                    <p className="text-sm font-black text-[#1F2933]">Seller Type</p>
                    <p className="mt-1 text-sm font-semibold text-[#667085]">Service Provider</p>
                  </div>
                )}

                <div className="space-y-2">
                  <label className="block text-sm font-bold text-[#1F2933]">
                    Contact Person Name <span className="text-[#ED3500]">*</span>
                  </label>
                  <input
                    type="text"
                    name="contactName"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    required
                    placeholder="Primary contact person"
                    className="h-11 w-full rounded-md border border-[#E5E7EB] bg-white px-3 text-sm outline-none focus:border-[#ED3500]"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-sm font-bold text-[#1F2933]">
                    Contact Phone Number <span className="text-[#ED3500]">*</span>
                  </label>
                  <input
                    type="tel"
                    name="contactPhone"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    required
                    placeholder="+91 9876543210"
                    className="h-11 w-full rounded-md border border-[#E5E7EB] bg-white px-3 text-sm outline-none focus:border-[#ED3500]"
                  />
                </div>

                <div className="space-y-2 md:col-span-2">
                  <label className="block text-sm font-bold text-[#1F2933]">Business Description</label>
                  <textarea
                    name="businessDescription"
                    rows={4}
                    value={businessDescription}
                    onChange={(e) => setBusinessDescription(e.target.value)}
                    placeholder="Describe your store, products, origin, and fulfillment capacity..."
                    className="w-full rounded-md border border-[#E5E7EB] bg-white p-3 text-sm outline-none focus:border-[#ED3500]"
                  />
                </div>
              </div>

              {/* Step Error Notice */}
              {stepError ? (
                <div className="mt-5 rounded-lg border border-[#F5B7B7] bg-[#FDECEC] p-3.5 text-xs font-bold text-[#8A1F1F]">
                  {stepError}
                </div>
              ) : null}

              {/* Navigation Bar */}
              <div className="mt-7 flex items-center justify-between border-t border-[#EEF1F4] pt-5">
                <Button type="button" variant="outline" onClick={goToPreviousStep} className="gap-2">
                  <ArrowLeft className="h-4 w-4" /> Back to Tax Details
                </Button>
                <Button type="button" onClick={goToNextStep} className="gap-2">
                  Continue to Address <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </section>
          ) : null}

          {/* STEP 3: PICKUP & OPERATING ADDRESS */}
          {currentStep === 3 ? (
            <section className="rounded-2xl border border-[#E1E6EB] bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#FFF0EC] text-base font-black text-[#ED3500]">
                  3
                </span>
                <SectionHeading
                  title={isServiceOnlyMode(commerceMode) ? "Service Location & Coverage" : "Pickup & Operating Address"}
                  description="Select the verified physical origin used for logistics, courier package pickup, and customer distance calculations."
                />
              </div>

              {/* GST Address Autofill Prompt */}
              {gstAddressSnapshot?.line1 ? (
                <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-[#B8E5CE] bg-[#F0FDF6] p-3.5">
                  <div className="text-xs">
                    <span className="font-black text-[#0F8A5F]">Registered GST Address Available:</span>
                    <p className="mt-0.5 text-[#526271]">
                      {gstAddressSnapshot.line1}, {gstAddressSnapshot.city}, {gstAddressSnapshot.state} - {gstAddressSnapshot.pincode}
                    </p>
                  </div>
                  <Button type="button" size="sm" variant="outline" onClick={copyGstAddressToFields}>
                    Copy from GST
                  </Button>
                </div>
              ) : null}

              <div className="mt-5 grid gap-4">
                <div className="space-y-2">
                  <label className="block text-sm font-bold text-[#1F2933]">
                    {isServiceOnlyMode(commerceMode) ? "Service Base Address" : "Address Line 1"} <span className="text-[#ED3500]">*</span>
                  </label>
                  <input
                    type="text"
                    name="line1"
                    value={addressLine1}
                    onChange={(e) => setAddressLine1(e.target.value)}
                    required
                    placeholder="Building, street, door no., or commercial complex"
                    className="h-11 w-full rounded-md border border-[#E5E7EB] bg-white px-3 text-sm outline-none focus:border-[#ED3500]"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-sm font-bold text-[#1F2933]">Address Line 2 (Optional)</label>
                  <input
                    type="text"
                    name="line2"
                    value={addressLine2}
                    onChange={(e) => setAddressLine2(e.target.value)}
                    placeholder="Landmark, floor, unit no."
                    className="h-11 w-full rounded-md border border-[#E5E7EB] bg-white px-3 text-sm outline-none focus:border-[#ED3500]"
                  />
                </div>

                <LocationFields
                  defaultValue={{ countryCode: "IN" }}
                  inputClassName="h-11 w-full rounded-md border border-[#E5E7EB] bg-white px-3 text-sm outline-none focus:border-[#ED3500]"
                />

                <MapLocationPicker
                  authHeaders={auth.authHeaders}
                  disabled={onboardingMutation.isPending}
                  radiusPreviewKm={5}
                />
              </div>

              {/* Step Error Notice */}
              {stepError ? (
                <div className="mt-5 rounded-lg border border-[#F5B7B7] bg-[#FDECEC] p-3.5 text-xs font-bold text-[#8A1F1F]">
                  {stepError}
                </div>
              ) : null}

              {/* Navigation Bar */}
              <div className="mt-7 flex items-center justify-between border-t border-[#EEF1F4] pt-5">
                <Button type="button" variant="outline" onClick={goToPreviousStep} className="gap-2">
                  <ArrowLeft className="h-4 w-4" /> Back to Store Profile
                </Button>
                <Button type="button" onClick={goToNextStep} className="gap-2">
                  Continue to Documents <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </section>
          ) : null}

          {/* STEP 4: VERIFICATION DOCUMENTS */}
          {currentStep === 4 ? (
            <section className="rounded-2xl border border-[#E1E6EB] bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#FFF0EC] text-base font-black text-[#ED3500]">
                  4
                </span>
                <SectionHeading
                  title="Upload Verification Documents"
                  description="Upload proof documents for identity and bank account review. Verified GST registrations automatically waive physical certificate upload."
                />
              </div>

              {/* GST Certificate Waived Banner */}
              {isGstWaived ? (
                <div className="mt-5 flex items-start gap-3 rounded-xl border border-[#B8E5CE] bg-[#F0FDF6] p-4 text-xs">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#0F8A5F]" />
                  <div>
                    <p className="font-black text-[#0F8A5F]">GST Registration Certificate Waived</p>
                    <p className="mt-0.5 leading-5 text-[#526271]">
                      Your GSTIN was verified directly against the GST portal. No physical certificate upload is required for statutory tax approval.
                    </p>
                  </div>
                </div>
              ) : null}

              <div className="mt-5 grid gap-3">
                {verificationDocuments
                  .filter((doc) => {
                    if (isServiceOnlyMode(commerceMode) && ["PAN_CARD", "GST_CERTIFICATE", "FSSAI_CERTIFICATE"].includes(doc.type)) {
                      return false;
                    }
                    if (doc.type === "GST_CERTIFICATE" && (isGstWaived || selectedTaxRegistrationStatus === "NOT_REGISTERED")) {
                      return false;
                    }
                    return true;
                  })
                  .map((document) => ({
                    ...document,
                    required: sellerDocumentIsRequired(document, selectedTaxRegistrationStatus, isGstWaived),
                  }))
                  .sort((left, right) => Number(right.required) - Number(left.required))
                  .map((displayDocument) => (
                    <DocumentUploadField
                      key={displayDocument.type}
                      document={displayDocument}
                      value={documents.find((item) => item.documentType === displayDocument.type)}
                      authHeaders={auth.authHeaders}
                      disabled={onboardingMutation.isPending}
                      onUploaded={(uploaded) =>
                        setDocuments((current) => [
                          ...current.filter((item) => item.documentType !== uploaded.documentType),
                          uploaded,
                        ])
                      }
                    />
                  ))}
              </div>

              {/* Step Error Notice */}
              {stepError ? (
                <div className="mt-5 rounded-lg border border-[#F5B7B7] bg-[#FDECEC] p-3.5 text-xs font-bold text-[#8A1F1F]">
                  {stepError}
                </div>
              ) : null}

              {/* Navigation Bar */}
              <div className="mt-7 flex items-center justify-between border-t border-[#EEF1F4] pt-5">
                <Button type="button" variant="outline" onClick={goToPreviousStep} className="gap-2">
                  <ArrowLeft className="h-4 w-4" /> Back to Address
                </Button>
                <Button type="button" onClick={goToNextStep} className="gap-2">
                  Continue to Review & Plan <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </section>
          ) : null}

          {/* STEP 5: REVIEW, PLAN & FINAL SUBMISSION */}
          {currentStep === 5 ? (
            <section className="rounded-2xl border border-[#E1E6EB] bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#FFF0EC] text-base font-black text-[#ED3500]">
                  5
                </span>
                <SectionHeading
                  title="Plan Selection & Final Review"
                  description="Review your onboarding details and select your marketplace subscription plan before submitting."
                />
              </div>

              {/* SUMMARY CARD */}
              <div className="mt-6 rounded-2xl border border-[#E1E6EB] bg-[#F8FAFC] p-4 sm:p-5">
                <h3 className="text-xs font-black uppercase tracking-wider text-[#ED3500]">Onboarding Summary</h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 text-xs">
                  <div>
                    <span className="text-[#667085]">Store Name:</span>
                    <p className="font-black text-[#1F2933]">{storeName || "—"}</p>
                  </div>
                  <div>
                    <span className="text-[#667085]">Selling Mode:</span>
                    <p className="font-bold text-[#1F2933]">{registrationModeLabel(commerceMode)}</p>
                  </div>
                  <div>
                    <span className="text-[#667085]">Tax Registration:</span>
                    <p className="font-bold text-[#1F2933]">
                      {selectedTaxRegistrationStatus === "NOT_REGISTERED" ? "Exempt / Non-GST" : gstinInput || "Registered"}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#667085]">Legal Entity:</span>
                    <p className="font-bold text-[#1F2933]">{businessLegalName || businessType || "—"}</p>
                  </div>
                  <div>
                    <span className="text-[#667085]">Pickup Address:</span>
                    <p className="font-semibold text-[#1F2933]">{addressLine1 || "—"}</p>
                  </div>
                  <div>
                    <span className="text-[#667085]">Uploaded Proofs:</span>
                    <p className="font-bold text-[#0F8A5F]">{documents.length} document(s) uploaded {isGstWaived ? "+ GST Waived" : ""}</p>
                  </div>
                </div>
              </div>

              {/* PLAN PICKER */}
              <div className="mt-6">
                {validInitialPlanId ? (
                  <div className="flex flex-col gap-3 rounded-lg border border-[#ED3500]/20 bg-[#FFF0EC] p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-black text-[#1F2933]">Selected Plan</p>
                      <div className="mt-2 flex items-center gap-3">
                        <span className="text-lg font-black text-[#123A5A]">
                          {plans.find((p) => p.id === selectedPlanId)?.name ?? "Loading plan..."}
                        </span>
                        <span className="rounded-full bg-[#123A5A] px-2.5 py-0.5 text-xs font-bold text-white">
                          {plans.find((p) => p.id === selectedPlanId)?.pricePaise === 0
                            ? "Free"
                            : formatMoney(
                                plans.find((p) => p.id === selectedPlanId)?.pricePaise ?? 0,
                                plans.find((p) => p.id === selectedPlanId)?.currency ?? "INR"
                              )}
                        </span>
                      </div>
                    </div>
                    <Link
                      href={`/seller/choose-plan?mode=${commerceMode.toLowerCase()}`}
                      className="inline-flex h-9 items-center justify-center rounded-md border border-[#ED3500] bg-white px-4 text-sm font-bold text-[#ED3500] transition hover:bg-[#ED3500] hover:text-white"
                    >
                      Change plan
                    </Link>
                    <input type="hidden" name="subscriptionPlanId" value={selectedPlanId} />
                  </div>
                ) : (
                  <PlanPicker
                    plans={plans}
                    selectedPlanId={selectedPlanId}
                    defaultPlanId={defaultPlanId}
                    loading={plansQuery.isLoading}
                    error={plansQuery.error}
                    audience={primaryCapability}
                    mode={commerceMode}
                    onChange={setSelectedPlanId}
                  />
                )}
              </div>

              {/* SUBMISSION ACTION */}
              <div className="mt-6 rounded-xl border border-[#F4C7B8] bg-[#FFF8F5] p-4 sm:p-5">
                <div className="flex items-start gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#FFF0EC] text-[#ED3500]">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-black text-[#1F2933]">Ready to Submit</p>
                    <p className="mt-1 text-xs font-semibold leading-5 text-[#667085]">
                      Clicking submit will open policy consent confirmation. Please ensure your details match official documents for rapid verification.
                    </p>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between">
                  <Button type="button" variant="outline" onClick={goToPreviousStep} className="gap-2">
                    <ArrowLeft className="h-4 w-4" /> Back to Documents
                  </Button>
                  <Button type="submit" disabled={onboardingMutation.isPending} className="gap-2">
                    {onboardingMutation.isPending ? "Submitting..." : `Submit ${primaryLabel} profile for review`}
                  </Button>
                </div>

                {state.status === "success" ? (
                  <div className="mt-4"><StatusBadge tone="success">{state.message}</StatusBadge></div>
                ) : null}
                {state.status === "error" ? (
                  <div className="mt-4"><StatusBadge tone="danger">{state.message}</StatusBadge></div>
                ) : null}
              </div>
            </section>
          ) : null}
        </div>

        {/* Right Sidebar Checklist */}
        <aside className="order-1 self-start xl:order-2 xl:sticky xl:top-8">
          <OnboardingCompletionStatus status={onboardingStatus} commerceMode={commerceMode} />
        </aside>
      </form>

      {/* PAN Discovery Dialog */}
      <PanDiscoveryDialog
        open={panDiscoveryOpen}
        onClose={() => setPanDiscoveryOpen(false)}
        panInput={panDiscoveryInput}
        onPanChange={setPanDiscoveryInput}
        onSearch={() => void handleDiscoverPan()}
        isSearching={isDiscoveringPan}
        error={panDiscoveryError}
        result={panDiscoveryResult}
        onSelectGstin={handleSelectDiscoveredGstin}
      />

      {/* Policy Consent Dialog */}
      <SellerPolicyConsentDialog
        open={consentOpen}
        termsAccepted={termsAccepted}
        privacyAccepted={privacyAccepted}
        sellerPolicyAccepted={sellerPolicyAccepted}
        termsRead={termsRead}
        privacyRead={privacyRead}
        sellerPolicyRead={sellerPolicyRead}
        submitting={onboardingMutation.isPending}
        onTermsChange={setTermsAccepted}
        onPrivacyChange={setPrivacyAccepted}
        onSellerPolicyChange={setSellerPolicyAccepted}
        onTermsRead={() => setTermsRead(true)}
        onPrivacyRead={() => setPrivacyRead(true)}
        onSellerPolicyRead={() => setSellerPolicyRead(true)}
        onConfirm={confirmPolicyConsent}
        onClose={() => setConsentOpen(false)}
      />
    </>
  );
}

function PanDiscoveryDialog({
  open,
  onClose,
  panInput,
  onPanChange,
  onSearch,
  isSearching,
  error,
  result,
  onSelectGstin,
}: {
  open: boolean;
  onClose: () => void;
  panInput: string;
  onPanChange: (val: string) => void;
  onSearch: () => void;
  isSearching: boolean;
  error: string | null;
  result: PanDiscoveryDetails | null;
  onSelectGstin: (gstin: string) => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} className="relative z-50">
      <DialogBackdrop className="fixed inset-0 bg-black/40 backdrop-blur-sm transition-opacity" />
      <div className="fixed inset-0 z-10 overflow-y-auto p-4 sm:p-6 md:p-20">
        <DialogPanel className="mx-auto max-w-xl rounded-2xl bg-white p-6 shadow-2xl transition-all">
          <div className="flex items-start justify-between gap-3 border-b border-[#EEF1F4] pb-4">
            <div>
              <DialogTitle className="text-lg font-black text-[#1F2933]">
                Find Registered GSTINs by PAN
              </DialogTitle>
              <Description className="mt-1 text-xs font-semibold text-[#667085]">
                Enter your 10-character Business or Proprietor PAN to discover state registrations.
              </Description>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-[#667085] hover:bg-[#F1F3F5]"
            >
              ✕
            </button>
          </div>

          <div className="mt-4 space-y-4">
            <div>
              <label className="block text-xs font-black uppercase tracking-wider text-[#1F2933]">
                PAN Number
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  type="text"
                  maxLength={10}
                  value={panInput}
                  onChange={(e) => onPanChange(e.target.value.toUpperCase())}
                  placeholder="ABCDE1234F"
                  className="h-11 flex-1 rounded-lg border border-[#D9E2EA] px-3 font-mono text-sm uppercase font-bold outline-none focus:border-[#ED3500]"
                />
                <Button
                  type="button"
                  disabled={isSearching || panInput.trim().length !== 10}
                  onClick={onSearch}
                  className="h-11"
                >
                  {isSearching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                  {isSearching ? "Searching..." : "Search"}
                </Button>
              </div>
            </div>

            {error ? (
              <div className="rounded-lg border border-[#F5B7B7] bg-[#FDECEC] p-3 text-xs font-bold text-[#8A1F1F]">
                {error}
              </div>
            ) : null}

            {result?.gstinList && result.gstinList.length > 0 ? (
              <div className="mt-4">
                <p className="text-xs font-black uppercase text-[#667085]">
                  Found {result.gstinList.length} GSTIN Registration(s)
                </p>
                <div className="mt-2 max-h-60 overflow-y-auto divide-y divide-[#EEF1F4] rounded-lg border border-[#E1E6EB]">
                  {result.gstinList.map((item) => (
                    <div
                      key={item.gstin}
                      className="flex items-center justify-between p-3 hover:bg-[#F8FAFC]"
                    >
                      <div>
                        <p className="font-mono text-sm font-black text-[#1F2933]">
                          {item.maskedGstin || item.gstin}
                        </p>
                        <p className="text-xs font-semibold text-[#667085]">
                          {item.state} ({item.stateCode}) • {item.activeStatus}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant={item.activeStatus.toLowerCase() === "active" ? "primary" : "outline"}
                        onClick={() => onSelectGstin(item.gstin)}
                      >
                        Select & Verify
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  );
}

function SellerPolicyConsentDialog({
  open,
  termsAccepted,
  privacyAccepted,
  sellerPolicyAccepted,
  termsRead,
  privacyRead,
  sellerPolicyRead,
  submitting,
  onTermsChange,
  onPrivacyChange,
  onSellerPolicyChange,
  onTermsRead,
  onPrivacyRead,
  onSellerPolicyRead,
  onConfirm,
  onClose,
}: {
  open: boolean;
  termsAccepted: boolean;
  privacyAccepted: boolean;
  sellerPolicyAccepted: boolean;
  termsRead: boolean;
  privacyRead: boolean;
  sellerPolicyRead: boolean;
  submitting: boolean;
  onTermsChange: (checked: boolean) => void;
  onPrivacyChange: (checked: boolean) => void;
  onSellerPolicyChange: (checked: boolean) => void;
  onTermsRead: () => void;
  onPrivacyRead: () => void;
  onSellerPolicyRead: () => void;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const canConfirm =
    termsAccepted && privacyAccepted && sellerPolicyAccepted && !submitting;

  return (
    <Dialog open={open} onClose={() => !submitting && onClose()} className="relative z-50">
      <DialogBackdrop className="fixed inset-0 bg-black/40 backdrop-blur-sm transition-opacity" />
      <div className="fixed inset-0 z-10 overflow-y-auto p-4 sm:p-6 md:p-20">
        <DialogPanel className="mx-auto max-w-2xl rounded-2xl bg-white p-6 shadow-2xl transition-all sm:p-8">
          <div className="flex items-start justify-between gap-4 border-b border-[#EEF1F4] pb-5">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#FFDDD2] bg-[#FFF4F0] px-3 py-0.5 text-xs font-bold text-[#ED3500]">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Mandatory Compliance</span>
              </div>
              <DialogTitle className="mt-2 text-xl font-black text-[#123A5A]">
                Review and accept 1HandIndia seller policies
              </DialogTitle>
              <Description className="mt-1 text-sm font-semibold text-[#667085]">
                To complete your seller registration, please review and accept our marketplace policies.
              </Description>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-lg p-2 text-[#667085] hover:bg-[#F1F3F5] hover:text-[#1F2933] disabled:opacity-50"
            >
              ✕
            </button>
          </div>

          <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-[#DCE3E8] bg-[#F8FAFC] p-4">
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => onTermsChange(e.target.checked)}
                  disabled={submitting}
                  className="mt-1 h-4 w-4 rounded border-[#CBD5E1] text-[#ED3500] focus:ring-[#ED3500]"
                />
                <span className="text-xs font-semibold leading-5 text-[#334155]">
                  I have read and agree to the{" "}
                  <Link
                    href="https://1handindia.com/terms-and-conditions"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={onTermsRead}
                    className="font-bold text-[#ED3500] hover:underline"
                  >
                    Terms & Conditions <ExternalLink className="inline h-3 w-3" />
                  </Link>
                  .
                </span>
              </label>
            </div>

            <div className="rounded-xl border border-[#DCE3E8] bg-[#F8FAFC] p-4">
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={privacyAccepted}
                  onChange={(e) => onPrivacyChange(e.target.checked)}
                  disabled={submitting}
                  className="mt-1 h-4 w-4 rounded border-[#CBD5E1] text-[#ED3500] focus:ring-[#ED3500]"
                />
                <span className="text-xs font-semibold leading-5 text-[#334155]">
                  I have read and agree to the{" "}
                  <Link
                    href="https://1handindia.com/privacy-policy"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={onPrivacyRead}
                    className="font-bold text-[#ED3500] hover:underline"
                  >
                    Privacy Policy <ExternalLink className="inline h-3 w-3" />
                  </Link>
                  .
                </span>
              </label>
            </div>

            <div className="rounded-xl border border-[#DCE3E8] bg-[#F8FAFC] p-4">
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={sellerPolicyAccepted}
                  onChange={(e) => onSellerPolicyChange(e.target.checked)}
                  disabled={submitting}
                  className="mt-1 h-4 w-4 rounded border-[#CBD5E1] text-[#ED3500] focus:ring-[#ED3500]"
                />
                <span className="text-xs font-semibold leading-5 text-[#334155]">
                  I agree to 1HandIndia&apos;s{" "}
                  <Link
                    href="https://1handindia.com/seller-policy"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={onSellerPolicyRead}
                    className="font-bold text-[#ED3500] hover:underline"
                  >
                    Seller Policy <ExternalLink className="inline h-3 w-3" />
                  </Link>
                  ,{" "}
                  <Link
                    href="https://1handindia.com/shipping-policy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-bold text-[#ED3500] hover:underline"
                  >
                    Shipping Policy
                  </Link>
                  , and{" "}
                  <Link
                    href="https://1handindia.com/refund-return-policy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-bold text-[#ED3500] hover:underline"
                  >
                    Return & Refund Policy
                  </Link>
                  .
                </span>
              </label>
            </div>
          </div>

          <div className="mt-8 flex justify-end gap-3 border-t border-[#EEF1F4] pt-5">
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button type="button" disabled={!canConfirm} onClick={onConfirm}>
              {submitting ? "Submitting..." : "Accept & Submit Profile"}
            </Button>
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  );
}

function OnboardingCompletionStatus({
  status,
  commerceMode,
}: {
  status: {
    emailVerified: boolean;
    idVerified: boolean;
    signatureVerified: boolean;
    displayNameReady: boolean;
    pickupAddressReady: boolean;
    productListingCreated: boolean;
    serviceListingCreated: boolean;
    stockAdded: boolean;
  };
  commerceMode: SellerRegistrationMode;
}) {
  const serviceOnly = isServiceOnlyMode(commerceMode);
  const combined = commerceMode === "BOTH";
  const sections = [
    {
      title: "Account",
      phase: "application" as const,
      items: [
        { key: "email", label: "Email verified", complete: status.emailVerified },
      ],
    },
    {
      title: "Verification documents",
      phase: "application" as const,
      items: [
        { key: "id", label: "ID proof uploaded", complete: status.idVerified },
        { key: "signature", label: "Signature proof uploaded", complete: status.signatureVerified },
      ],
    },
    {
      title: serviceOnly ? "Service profile" : combined ? "Business and operating address" : "Store and pickup details",
      phase: "application" as const,
      items: [
        { key: "display", label: "Display name added", complete: status.displayNameReady },
        {
          key: "pickup",
          label: serviceOnly ? "Service base address added" : combined ? "Operating address added" : "Pickup address added",
          complete: status.pickupAddressReady,
        },
      ],
    },
    {
      title: "After approval",
      phase: "after-approval" as const,
      items:
        serviceOnly
          ? [{ key: "service-listing", label: "Create your first service", complete: status.serviceListingCreated }]
          : combined
            ? [
                { key: "product-listing", label: "Create your first product", complete: status.productListingCreated },
                { key: "service-listing", label: "Create your first service", complete: status.serviceListingCreated },
                { key: "stock", label: "Add product stock", complete: status.stockAdded },
              ]
            : [
                { key: "product-listing", label: "Create your first listing", complete: status.productListingCreated },
                { key: "stock", label: "Add stock", complete: status.stockAdded },
              ],
    },
  ];
  const applicationItems = sections
    .filter((section) => section.phase === "application")
    .flatMap((section) => section.items);
  const completedApplicationItems = applicationItems.filter((item) => item.complete).length;
  const progress = Math.round(
    (completedApplicationItems / applicationItems.length) * 100,
  );
  const firstIncompleteItem = applicationItems.find((item) => !item.complete);

  return (
    <section className="overflow-hidden rounded-xl border border-[#E1E6EB] bg-white shadow-sm">
      <div className="border-b border-[#EEF1F4] p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.14em] text-[#ED3500]">Application progress</p>
            <h2 className="mt-2 text-lg font-black leading-6 text-[#123A5A]">Complete your profile</h2>
          </div>
          <span className="rounded-full bg-[#FFF0EC] px-3 py-1 text-sm font-black text-[#ED3500]">
            {progress}%
          </span>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-[#F1F3F5]">
          <div className="h-full rounded-full bg-[#ED3500] transition-[width]" style={{ width: `${progress}%` }} />
        </div>
        <p className="mt-2 text-xs font-bold text-[#667085]">
          {completedApplicationItems} of {applicationItems.length} application checks complete
        </p>
        {firstIncompleteItem ? (
          <div className="mt-4 rounded-lg bg-[#FFF8F5] p-3">
            <p className="text-[10px] font-black uppercase tracking-[0.12em] text-[#ED3500]">Next required action</p>
            <p className="mt-1 text-sm font-bold text-[#1F2933]">{firstIncompleteItem.label}</p>
          </div>
        ) : (
          <div className="mt-4 rounded-lg bg-[#F0FDF6] p-3 text-sm font-bold text-[#0F8A5F]">
            Application details are ready for review.
          </div>
        )}
      </div>

      <div className="p-5">
        <div className="grid gap-5">
          {sections.map((section) => (
            <div key={section.title} className={section.phase === "after-approval" ? "border-t border-[#EEF1F4] pt-5" : undefined}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-black uppercase tracking-[0.1em] text-[#526271]">{section.title}</h3>
                {section.phase === "after-approval" ? (
                  <span className="rounded-full bg-[#F1F3F5] px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-[#667085]">
                    Not required now
                  </span>
                ) : null}
              </div>
              <div className="mt-3 grid gap-2.5">
                {section.items.map((item) => (
                  <OnboardingCompletionItem
                    key={item.key}
                    label={item.label}
                    state={
                      item.complete
                        ? "complete"
                        : section.phase === "application" && item.key === firstIncompleteItem?.key
                          ? "current"
                          : "pending"
                    }
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

type OnboardingStatusItemState = "complete" | "current" | "pending";

function OnboardingCompletionItem({
  label,
  state,
}: {
  label: string;
  state: OnboardingStatusItemState;
}) {
  const complete = state === "complete";
  const current = state === "current";

  return (
    <div className="flex items-center gap-2.5 text-sm">
      <span
        className={
          complete
            ? "text-[#32B877]"
            : current
              ? "text-[#ED3500]"
              : "text-[#A7B1BA]"
        }
      >
        {complete ? (
          <CheckCircle2 className="h-4 w-4" aria-label="Completed" />
        ) : current ? (
          <CircleDot className="h-4 w-4" aria-label="Current" />
        ) : (
          <Circle className="h-4 w-4" aria-label="Pending" />
        )}
      </span>
      <span className={complete ? "font-semibold text-[#111827]" : "font-semibold text-[#667085]"}>
        {label}
      </span>
    </div>
  );
}

function PlanPicker({
  plans,
  selectedPlanId,
  defaultPlanId,
  loading,
  error,
  audience,
  mode,
  onChange,
}: {
  plans: SellerSubscriptionPlan[];
  selectedPlanId: string;
  defaultPlanId: string;
  loading: boolean;
  error: Error | null;
  audience: "RETAIL" | "SERVICE";
  mode: SellerRegistrationMode;
  onChange: (planId: string) => void;
}) {
  const combined = mode === "BOTH";
  return (
    <section className="rounded-lg border border-[#D9E2EA] bg-[#F8FAFC] p-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-md bg-[#FFF0EC] text-[#ED3500]">
          <CreditCard className="h-5 w-5" aria-hidden="true" />
        </span>
        <SectionHeading
          title={combined ? "Combined seller subscription plan" : audience === "SERVICE" ? "Service subscription plan" : "Seller subscription plan"}
          description={
            combined
              ? "Combined onboarding uses the retail/default seller plan now; service capability is enabled on the same verified profile."
              : audience === "SERVICE"
              ? "Choose the service-provider plan for bookings, quotes, featured service slots, and recurring billing readiness."
              : "Choose the plan for onboarding. Paid monthly and yearly plans are authorised after verification."
          }
        />
      </div>

      {loading ? (
        <p className="mt-4 text-sm font-semibold text-[#667085]">Loading seller plans</p>
      ) : null}
      {error ? (
        <p className="mt-4 rounded-md bg-[#FDECEC] px-3 py-2 text-sm font-bold text-[#8A1F1F]">
          {userFacingApiErrorMessage(error)}
        </p>
      ) : null}
      {!loading && plans.length === 0 ? (
        <p className="mt-4 text-sm font-semibold text-[#667085]">
          No active {combined ? "combined" : audience === "SERVICE" ? "service" : "seller"} plans configured. Default plan terms will be applied during verification.
        </p>
      ) : null}

      <div className="mt-4 grid gap-3">
        {plans.map((plan) => (
          <label
            key={plan.id}
            className={`block cursor-pointer rounded-lg border p-4 transition ${
              selectedPlanId === plan.id
                ? "border-[#ED3500] bg-white shadow-sm"
                : "border-[#D9E2EA] bg-white/70 hover:border-[#ED3500]"
            }`}
          >
            <input
              type="radio"
              name="subscriptionPlanId"
              value={plan.id}
              checked={selectedPlanId === plan.id}
              onChange={() => onChange(plan.id)}
              className="sr-only"
            />
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-base font-black text-[#1F2933]">{plan.name}</p>
                  {plan.id === defaultPlanId || plan.isDefault ? (
                    <StatusBadge tone="success">Default</StatusBadge>
                  ) : null}
                  <StatusBadge tone="info">{humanize(plan.billingCycle)}</StatusBadge>
                </div>
                <p className="mt-2 text-sm leading-6 text-[#667085]">
                  {plan.description ?? "Seller onboarding plan."}
                </p>
                <p className="mt-2 text-xs font-bold text-[#667085]">
                  {combined
                    ? `Products ${limitLabel(plan.productLimit)} / Featured ${limitLabel(plan.featuredProductLimit)} / Services enabled`
                    : audience === "SERVICE"
                    ? `Featured service slots ${limitLabel(plan.featuredProductLimit)}`
                    : `Products ${limitLabel(plan.productLimit)} / Featured ${limitLabel(plan.featuredProductLimit)} / B2B ${limitLabel(plan.b2bEnquiryLimit)}`}
                </p>
                {plan.pricePaise > 0 && plan.billingCycle !== "LIFETIME" ? (
                  <p className="mt-2 text-xs font-bold text-[#8A5A00]">
                    Recurring Razorpay authorisation starts only after verification.
                  </p>
                ) : null}
              </div>
              <p className="text-lg font-black text-[#163B5C]">
                {formatMoney(plan.pricePaise, plan.currency)}
              </p>
            </div>
          </label>
        ))}
      </div>
    </section>
  );
}

function SellerSignInGate({
  status,
  error,
  onRetry,
  returnPath,
}: {
  status: string;
  error?: string | undefined;
  onRetry: () => void;
  returnPath: string;
}) {
  if (status === "error") {
    return (
      <div className="rounded-lg border border-[#F5B7B7] bg-[#FDECEC] p-5 text-sm font-semibold text-[#8A1F1F]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span>{error ?? "Unable to prepare your account session."}</span>
          <Button type="button" variant="outline" onClick={onRetry}>
            <RefreshCw size={16} /> Retry
          </Button>
        </div>
      </div>
    );
  }

  if (status !== "signed-out") {
    return <LoadingPanel />;
  }

  return (
    <section className="rounded-3xl border border-[#E2E8F0] bg-white p-6 sm:p-10 shadow-sm">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-2xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#ED3500]/20 bg-[#FFF4F0] px-3.5 py-1 text-xs font-black text-[#ED3500]">
            <ShieldCheck className="h-4 w-4" />
            Merchant Authentication Required
          </div>
          <h2 className="mt-4 text-2xl font-black text-[#0F172A] sm:text-3xl">
            Start your 1HandIndia Seller Onboarding
          </h2>
          <p className="mt-2 text-sm leading-6 text-[#64748B] sm:text-base">
            Please sign in or create your verified seller account to submit store details, bank information,
            and KYC documents. Your selected plan and category settings are saved automatically.
          </p>
          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#F1F5F9] bg-[#F8FAFC] p-3 text-xs font-semibold text-[#475467]">
              <span className="block font-black text-[#0F172A]">1. Sign In / Register</span>
              Verify phone or email
            </div>
            <div className="rounded-xl border border-[#F1F5F9] bg-[#F8FAFC] p-3 text-xs font-semibold text-[#475467]">
              <span className="block font-black text-[#0F172A]">2. Store & Tax Profile</span>
              GSTIN, PAN & bank details
            </div>
            <div className="rounded-xl border border-[#F1F5F9] bg-[#F8FAFC] p-3 text-xs font-semibold text-[#475467]">
              <span className="block font-black text-[#0F172A]">3. Start Selling</span>
              Rapid verification & launch
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row lg:flex-col shrink-0">
          <Button asChild size="lg" className="bg-[#ED3500] font-black text-white shadow-sm hover:bg-[#D42F00]">
            <Link href={`/seller/sign-in?redirect_url=${encodeURIComponent(returnPath)}`}>
              <LogIn className="mr-2 h-4 w-4" /> Sign In to Continue
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg" className="border-[#CBD5E1] font-bold text-[#334155] hover:bg-[#F8FAFC]">
            <Link href={`/seller/sign-up?redirect_url=${encodeURIComponent(returnPath)}`}>
              Create Merchant Account
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
}

function LoadingPanel() {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-[#E5E7EB] bg-white p-5 text-sm font-semibold text-[#667085] shadow-sm">
      <Loader2 className="h-4 w-4 animate-spin text-[#163B5C]" aria-hidden="true" />
      Preparing seller onboarding
    </div>
  );
}

function DocumentUploadField({
  document,
  value,
  authHeaders,
  disabled,
  onUploaded,
}: {
  document: { type: SellerDocumentType; label: string; description: string; required: boolean };
  value?: SellerDocumentUploadResult | undefined;
  authHeaders: IndihubAuthHeaders;
  disabled?: boolean;
  onUploaded: (uploaded: SellerDocumentUploadResult) => void;
}) {
  const [status, setStatus] = useState<{ type: "idle" | "uploading" | "error"; message?: string }>({
    type: "idle",
  });

  async function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    setStatus({ type: "uploading", message: "Uploading document..." });
    try {
      const uploaded = await uploadSellerDocument(authHeaders, file, document.type);
      onUploaded(uploaded);
      setStatus({ type: "idle" });
    } catch (error) {
      setStatus({
        type: "error",
        message: userFacingApiErrorMessage(error),
      });
    } finally {
      event.target.value = "";
    }
  }

  return (
    <label
      className={`group block cursor-pointer rounded-xl border p-4 outline-none transition focus-within:ring-2 focus-within:ring-[#ED3500] focus-within:ring-offset-2 ${
        status.type === "error"
          ? "border-[#E7A6A6] bg-[#FFF8F8]"
          : value
            ? "border-[#B8E5CE] bg-[#F3FCF7]"
            : document.required
              ? "border-[#E7D4CD] bg-[#FFFCFB] hover:border-[#ED3500]/50"
              : "border-[#E1E6EB] bg-[#FAFBFC] hover:border-[#BFC9D1]"
      }`}
    >
      <span className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <span className="flex min-w-0 flex-1 items-start gap-3">
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${value ? "bg-[#DDF7E9] text-[#0F8A5F]" : document.required ? "bg-[#FFF0EC] text-[#ED3500]" : "bg-[#EEF3F6] text-[#526271]"}`}>
            {value ? <CheckCircle2 className="h-5 w-5" aria-hidden="true" /> : <FileText className="h-5 w-5" aria-hidden="true" />}
          </span>
          <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-black text-[#1F2933]">{document.label}</span>
            {document.required ? (
              <span className="inline-flex items-center rounded-full bg-[#FFF0EC] px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-[#ED3500]">
                Required
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full bg-[#EEF1F4] px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-[#7C8995]">
                Optional
              </span>
            )}
          </span>
          <span className="mt-1 block text-xs font-semibold leading-5 text-[#667085]">
            {value ? (
              <span className="block truncate font-bold text-[#0F8A5F] [&>span:first-child]:hidden">
                <span>✓</span>
                <span>{value.fileName}</span>
              </span>
            ) : (
              document.description
            )}
          </span>
          </span>
        </span>
        <span className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-[#D8E2EA] bg-white px-4 text-xs font-black text-[#123A5A] shadow-sm transition group-hover:border-[#ED3500] group-hover:text-[#ED3500]">
          {status.type === "uploading" ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Upload className="h-4 w-4" aria-hidden="true" />
          )}
          {status.type === "uploading" ? "Uploading" : value ? "Replace file" : "Choose file"}
        </span>
      </span>
      <input
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp"
        disabled={disabled || status.type === "uploading"}
        onChange={onFileChange}
        className="sr-only"
      />
      {status.type === "error" ? (
        <span className="mt-2 block text-xs font-bold text-[#B42318]">{status.message}</span>
      ) : null}
    </label>
  );
}

function Field({
  label,
  name,
  type = "text",
  required = false,
  placeholder,
  defaultValue,
  readOnly = false,
  step,
  info,
}: {
  label: string;
  name: string;
  type?: string;
  required?: boolean;
  placeholder?: string;
  defaultValue?: string | null | undefined;
  readOnly?: boolean;
  step?: string | undefined;
  info?: ReactNode;
}) {
  const inputId = `seller-registration-${name}`;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <label htmlFor={inputId} className="block text-sm font-bold text-[#1F2933]">
          {label}
        </label>
        {info}
      </div>
      <input
        id={inputId}
        name={name}
        type={type}
        required={required}
        placeholder={placeholder}
        defaultValue={defaultValue ?? ""}
        readOnly={readOnly}
        step={step}
        className="h-11 w-full rounded-md border border-[#E5E7EB] bg-white px-3 text-sm outline-none focus:border-[#ED3500] read-only:bg-[#F8FAFC] read-only:text-[#667085]"
      />
    </div>
  );
}

function formValue(form: FormData, name: string) {
  return String(form.get(name) ?? "").trim();
}

function optionalFormValue(form: FormData, name: string) {
  const value = formValue(form, name);
  return value ? value : undefined;
}

function nullableFormValue(form: FormData, name: string) {
  if (!form.has(name)) {
    return undefined;
  }

  return optionalFormValue(form, name) ?? null;
}

function nullableCoordinatePair(form: FormData) {
  const latitude = nullableNumberValue(form, "latitude");
  const longitude = nullableNumberValue(form, "longitude");

  if (latitude === undefined && longitude === undefined) {
    return {};
  }

  if (typeof latitude === "number" && typeof longitude === "number") {
    return { latitude, longitude };
  }

  return { latitude: null, longitude: null };
}

function nullableNumberValue(form: FormData, name: string) {
  if (!form.has(name)) {
    return undefined;
  }

  const value = optionalFormValue(form, name);
  if (value === undefined) {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function sellerCapabilities(seller?: { enabledCapabilities?: SellerCapability[]; primaryCapability?: SellerCapability; sellerType?: string } | null) {
  if (!seller) {
    return [] as SellerCapability[];
  }

  if (seller.enabledCapabilities?.length) {
    return seller.enabledCapabilities;
  }

  if (seller.primaryCapability) {
    return [seller.primaryCapability];
  }

  return [seller.sellerType === "SERVICE_PROVIDER" ? "SERVICE" : "RETAIL"] as SellerCapability[];
}

function primarySellerCapability(seller?: { primaryCapability?: SellerCapability; sellerType?: string } | null) {
  if (seller?.primaryCapability) {
    return seller.primaryCapability;
  }

  return seller?.sellerType === "SERVICE_PROVIDER" ? "SERVICE" : "RETAIL";
}

function enabledCapabilitiesForMode(mode: SellerRegistrationMode): SellerCapability[] {
  return mode === "BOTH" ? ["RETAIL", "SERVICE"] : [mode];
}

function isServiceOnlyMode(mode: SellerRegistrationMode) {
  return mode === "SERVICE";
}

function registrationModeLabel(mode: SellerRegistrationMode) {
  if (mode === "BOTH") {
    return "combined";
  }

  return mode === "SERVICE" ? "service" : "retail";
}

function hasChecklistDocumentType(
  documents: Array<{ documentType: string; status?: string | null }>,
  documentTypes: SellerDocumentType[],
) {
  const expectedTypes = new Set<string>(documentTypes);
  return documents.some(
    (document) =>
      expectedTypes.has(document.documentType) &&
      (document.status === undefined || document.status === "APPROVED"),
  );
}

function isPickupAddressReady(address?: {
  line1?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
}) {
  return Boolean(
    address?.line1?.trim() &&
      address.city?.trim() &&
      address.state?.trim() &&
      address.pincode?.trim(),
  );
}

function normalizeIndianPhone(value?: string | null) {
  const digits = value?.replace(/\D/g, "") ?? "";
  const normalized = digits.length > 10 ? digits.slice(-10) : digits;

  return /^[6-9]\d{9}$/.test(normalized) ? normalized : undefined;
}

function limitLabel(value?: number | null) {
  return value === null || value === undefined ? "Unlimited" : value;
}

function humanize(value?: string | null) {
  return value
    ? value
        .replace(/_/g, " ")
        .toLowerCase()
        .replace(/\b\w/g, (char) => char.toUpperCase())
    : "Not set";
}
