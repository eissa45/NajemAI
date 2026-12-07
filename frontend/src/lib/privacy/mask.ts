// Same patterns as backend/app/Services/PrivacyGuardService.php:
// Emirates ID keeps its 784 prefix and check digit; IBANs keep only "AE".
export function maskSensitive(text: string): string {
  return text
    .replace(/(^|\D)784[-\s]?\d{4}[-\s]?\d{7}[-\s]?(\d)(?!\d)/g, '$1784-****-*******-$2')
    .replace(/\bAE\s?\d{2}(?:\s?\d){19}\b/gi, 'AE** *** **** **** **** ***');
}
