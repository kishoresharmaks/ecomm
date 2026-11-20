/**
 * Privacy Sanitizer Utility
 *
 * Sanitizes public-facing user, seller, and contact fields to prevent personal
 * phone number and email leaks (OWASP A01:2021 Broken Access Control / Sensitive Data Exposure)
 * on unauthenticated storefront endpoints.
 */

const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

/**
 * Returns true if the string is primarily composed of telephone digits.
 */
export function isPhoneNumberLike(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }

  const digitsOnly = trimmed.replace(/\D/g, "");
  // Standard phone numbers globally have 8 to 15 digits
  if (digitsOnly.length < 8 || digitsOnly.length > 15) {
    return false;
  }

  // Check if after stripping phone characters (+, -, spaces, parentheses, dots),
  // there are no substantive alphabetical characters left
  const nonPhoneChars = trimmed.replace(/[\d\s+()\-.]/g, "");
  return nonPhoneChars.length === 0;
}

/**
 * Sanitizes an owner or contact name before exposing it in public storefront responses.
 *
 * 1. If the input is primarily a phone number (e.g. "9940875940", "+91 98401 23456"), returns null.
 * 2. If the input contains an embedded phone number or email (e.g. "Ramesh (9940875940)"), strips the contact digits.
 * 3. Preserves legitimate brand names that contain short numbers (e.g. "Studio 99", "Sector 14 Artisans").
 */
export function sanitizePublicOwnerName(rawName?: string | null): string | null {
  if (!rawName) {
    return null;
  }

  const trimmed = rawName.trim();
  if (!trimmed) {
    return null;
  }

  // If the entire value is phone-number-like, suppress it completely
  if (isPhoneNumberLike(trimmed)) {
    return null;
  }

  // Remove any embedded emails
  let sanitized = trimmed.replace(EMAIL_PATTERN, "");

  // Strip phone numbers with optional country code prefix (e.g. "+91 9840112233", "09840112233", "(555) 123-4567")
  sanitized = sanitized.replace(/(?:\+\d{1,4}[\s-]*)?(?:\(?\d{2,5}\)?[\s-]*)?\d{3,5}[\s-]?\d{3,5}/g, (match) => {
    const digits = match.replace(/\D/g, "");
    return digits.length >= 8 ? "" : match;
  });

  // Strip any remaining sequences of 8+ contiguous digits with optional '+' prefix
  sanitized = sanitized.replace(/(?:\+\d{1,4}[\s-]*)?\b\d{8,}\b/g, "");

  // Clean up residual punctuation and excess whitespace
  sanitized = sanitized
    .replace(/[()[\]{}<>|\\/+\-_~`=:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // If the remaining name is empty or trivially short (e.g. single character artifact), return null
  if (sanitized.length < 2) {
    return null;
  }

  return sanitized;
}
