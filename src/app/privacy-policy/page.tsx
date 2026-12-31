import Link from 'next/link';

export default function PrivacyPolicy() {
  return (
    <main className="policy-page">
      <Link href="/">← Back to Fashionyapa</Link>
      <h1>Privacy Policy</h1>
      <h2>Information you provide</h2>
      <p>When you place an order, Fashionyapa collects your name, email address, mobile number, delivery address and order details to process your purchase, arrange delivery and provide customer support.</p>
      <h2>Payments and order tracking</h2>
      <p>Online payments are handled by Razorpay. We use order and payment references to verify the payment status. To track an order, you need the order number and the mobile number used at checkout. Fashionyapa does not ask customers to share UPI PINs, passwords or OTPs through WhatsApp or email.</p>
      <h2>Shopping preferences</h2>
      <p>Your shopping bag and wishlist can be saved in your browser so you can return to them later. You can clear these preferences through your browser settings.</p>
      <h2>Questions about your information</h2>
      <p>To ask about your personal information or request a correction, contact <a href="mailto:fashionyapa07@gmail.com">fashionyapa07@gmail.com</a>. Please include your order reference if your question relates to an order, but never send your payment PIN, password or OTP.</p>
    </main>
  );
}
