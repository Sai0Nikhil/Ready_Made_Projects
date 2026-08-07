// WhatsApp click-to-chat integration.
//
// There is intentionally no WhatsApp API, backend service, or webhook here:
// after the backend has persisted the order, the customer is sent to a plain
// https://wa.me/ link with a pre-filled order message. Pricing, payment, and
// delivery are then negotiated manually with the business.

const BUSINESS_GREETING = 'Hello ProjectSpark,';

// Public deployment configuration (VITE_WHATSAPP_NUMBER), not a secret.
// Normalized to digits only, as required by wa.me click-to-chat URLs.
export function getWhatsAppNumber() {
  const raw = import.meta.env.VITE_WHATSAPP_NUMBER || '';
  return String(raw).replace(/\D/g, '');
}

// Builds the order message from real application data only. Never includes
// tokens, passwords, or any other credentials.
export function buildWhatsAppOrderMessage({ orderId, projectTitle, customerName, customerEmail, specs = {} }) {
  const lines = [
    BUSINESS_GREETING,
    '',
    'I would like to place an order.',
    '',
    `Order ID: ${orderId}`,
    '',
    'Project:',
    projectTitle,
  ];

  const features = (specs.features || []).filter(Boolean);
  if (features.length > 0) {
    lines.push('', 'Requirements:', ...features.map((feature) => `- ${feature}`));
  }

  if (specs.custom_requirements) {
    lines.push('', 'Additional Requirements:', specs.custom_requirements);
  }

  lines.push(
    '',
    'Customer:',
    `Name: ${customerName}`,
    `Email: ${customerEmail}`,
    '',
    'Please review my requirements and share the final price, payment details, and delivery timeline.',
    '',
    'Thank you.'
  );

  return lines.join('\n');
}

// Returns null when no business number is configured, so callers can show a
// fallback instead of producing a broken link.
export function buildWhatsAppUrl(message) {
  const number = getWhatsAppNumber();
  if (!number) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
