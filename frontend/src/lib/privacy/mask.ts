// Same patterns as backend/app/Services/PrivacyGuardService.php:
// Emirates ID keeps its 784 prefix and check digit; IBANs keep only "AE"; cards and UAE mobile
// numbers keep their last digits; emails keep their first letter and domain. TRNs are left as they are.

function isCard(candidate: string): boolean {
  const digits = candidate.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  if (digits.length === 15 && /^(784|100)/.test(digits)) return false; // Emirates ID, TRN
  if (/^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  [...digits].reverse().forEach((digit, i) => {
    let value = Number(digit);
    if (i % 2 === 1) {
      value *= 2;
      if (value > 9) value -= 9;
    }
    sum += value;
  });
  return sum % 10 === 0;
}

export function maskSensitive(text: string): string {
  return text
    .replace(/(^|\D)784[-\s]?\d{4}[-\s]?\d{7}[-\s]?(\d)(?!\d)/g, '$1784-****-*******-$2')
    .replace(/\bAE\s?\d{2}(?:\s?\d){19}\b/gi, 'AE** *** **** **** **** ***')
    .replace(/(?<![\d-])\d(?:[ -]?\d){12,18}(?![\d-])/g, match => (isCard(match) ? `**** **** **** ${match.replace(/\D/g, '').slice(-4)}` : match))
    .replace(/(?<![\d+])(?:\+971|00971|0)[\s-]?5\d[\s-]?\d{3}[\s-]?\d{2}(\d{2})(?!\d)/g, '+971 5* *** **$1')
    .replace(/\b([A-Za-z0-9])[A-Za-z0-9._%+-]*@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})\b/g, '$1***@$2');
}
