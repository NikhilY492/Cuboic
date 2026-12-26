/**
 * Normalizes a diner phone number into E.164 format using the configured
 * default country calling code (e.g. "+91") instead of stripping a fixed prefix.
 */
export function normalizePhoneNumber(
  raw: string,
  defaultCountryCode = '+91',
): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const ccDigits = defaultCountryCode.replace(/\D/g, '') || '91';
  if (trimmed.startsWith('+')) {
    const digits = trimmed.slice(1).replace(/\D/g, '');
    return digits ? `+${digits}` : '';
  }

  let digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';

  // Strip leading trunk '0' when local format is entered (e.g. 09876543210)
  if (digits.startsWith('0') && digits.length > 10) {
    digits = digits.replace(/^0+/, '');
  }

  if (digits.startsWith(ccDigits) && digits.length > 10) {
    return `+${digits}`;
  }

  return `+${ccDigits}${digits}`;
}
