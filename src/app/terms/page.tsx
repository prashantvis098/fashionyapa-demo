import Link from 'next/link';

export default function Terms() {
  return <main className="policy-page">
    <Link href="/">← Back to Fashionyapa</Link>
    <h1>Terms &amp; Conditions</h1>
    <h2>Orders and availability</h2>
    <p>Orders are subject to product availability and confirmation. Review the product description, price and variants before purchasing.</p>
    <h2>Delivery and shipping</h2>
    <p>Estimated delivery is 7–10 days. Shipping is ₹49 for orders below ₹1,999 and free for orders of ₹1,999 or more.</p>
    <h2>Payment and order confirmation</h2>
    <p>All new orders require full prepaid payment online at checkout through Razorpay. Cash on delivery is not available. An order is confirmed after successful payment verification.</p>
    <p>If your payment has been debited but your order is still pending, please do not pay again until the status has been checked. Use <Link href="/track-order">Track Order</Link> or contact our support team with your order number and payment reference. Never share your payment PIN, password or OTP.</p>
    <h2>Returns, exchanges and cancellation enquiries</h2>
    <p>Fashionyapa’s stated policy is no returns and no exchanges. Review your product details before ordering. If you have a cancellation or refund enquiry, contact customer support with your order details so we can review your request and the payment status.</p>
    <h2>Customer support</h2>
    <p>Support: <a href="mailto:fashionyapa07@gmail.com">fashionyapa07@gmail.com</a> · <a href="https://wa.me/919630777096">WhatsApp</a></p>
  </main>;
}
