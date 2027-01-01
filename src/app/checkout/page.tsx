'use client';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, LockKeyhole, ShoppingBag } from 'lucide-react';
import { CART_STORAGE_KEY, products } from '@/lib/products';

type CatalogProduct = (typeof products)[number] & { stock?: number };
export default function CheckoutPage() {
  const [cart, setCart] = useState<number[]>([]);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [catalogStatus, setCatalogStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingPayment, setPendingPayment] = useState('');
  const busyRef = useRef(false);
  const attemptRef = useRef<{ hash: string; requestId: string } | null>(null);
  const attemptKey = 'fashionyapa_checkout_attempt_v1';
  const pendingKey = 'fashionyapa_pending_payment_v1';
  const [form, setForm] = useState({ name: '', email: '', phone: '', address: '', city: '', state: 'Madhya Pradesh', pincode: '' });
  useEffect(() => {
    let active = true;
    try {
      const stored = JSON.parse(localStorage.getItem(CART_STORAGE_KEY) || '[]');
      setCart(Array.isArray(stored) ? stored.filter((id) => Number.isInteger(id)) : []);
      const pending = sessionStorage.getItem(pendingKey);
      if (pending) setPendingPayment(pending);
    } catch { setCart([]); }
    fetch('/api/products', { cache: 'no-store' }).then(r => r.json()).then(d => {
      if (!active) return;
      if (!d.configured || !Array.isArray(d.products)) { setCatalogStatus('error'); return; }
      setCatalog(d.products.map((p: Record<string, unknown>) => {
        const id = Number(p.storefront_id ?? p.id);
        const fallback = products.find(item => item.id === id);
        const supplied = String(p.image_url || p.image || '').trim();
        const price = p.price == null ? fallback?.price ?? null : Number(p.price);
        return { id, name: String(p.name || ''), subtitle: String(p.subtitle || p.description || ''), price: price !== null && Number.isFinite(price) && price > 0 ? price : null,
          tag: String(p.tag || ''), image: /^https?:\/\//i.test(supplied) ? supplied : fallback?.image || supplied,
          description: String(p.description || ''), stock: p.stock == null || !Number.isFinite(Number(p.stock)) ? undefined : Math.max(0, Math.floor(Number(p.stock))) };
      }));
      setCatalogStatus('ready');
    }).catch(() => { if (active) setCatalogStatus('error'); });
    return () => { active = false; };
  }, []);
  const lines = useMemo(() => catalog.map(p => ({ ...p, quantity: cart.filter(id => id === p.id).length })).filter(p => p.quantity > 0), [cart, catalog]);
  const missingItems = cart.some(id => !catalog.some(p => p.id === id));
  const invalidQuantity = lines.some(p => p.quantity > Math.min(20, p.stock ?? 20));
  const invalidPrice = lines.some(p => p.price === null);
  const cartIssue = missingItems ? 'Some products are no longer available. Remove them to continue.' : invalidQuantity ? 'Your bag exceeds available stock or the per-order limit. Return to your bag to adjust quantities.' : invalidPrice ? 'A product price is awaiting confirmation. Please remove it from your bag.' : '';
  function removeMissing() {
    const next = cart.filter(id => catalog.some(p => p.id === id));
    setCart(next);
    try { localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(next)); } catch {}
  }
  const subtotal = lines.reduce((sum, p) => sum + (p.price || 0) * p.quantity, 0);
  const shipping = subtotal === 0 || subtotal >= 1999 ? 0 : 49;
  const total = subtotal + shipping;
  function update(key: keyof typeof form, value: string) { setForm(current => ({ ...current, [key]: value })); }
  function unlock() { busyRef.current = false; setBusy(false); }
  function clearAttempt() { attemptRef.current = null; try { sessionStorage.removeItem(attemptKey); } catch {} }
  function resetPending() {
    if (!window.confirm('Only continue if Fashionyapa support has confirmed that no payment was captured. Start another checkout?')) return;
    setPendingPayment(''); clearAttempt(); try { sessionStorage.removeItem(pendingKey); } catch {}
    setNotice('You can now start a fresh checkout.');
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busyRef.current || pendingPayment) return;
    if (catalogStatus !== 'ready' || cartIssue || !lines.length) { setNotice(cartIssue || 'Refresh your bag before checkout.'); return; }
    busyRef.current = true; setBusy(true); setNotice('Preparing secure checkout…');
    try {
      if (lines.some(p => p.price === null || !Number.isFinite(p.price) || p.price <= 0)) throw new Error('A product price is awaiting confirmation. Please remove it from your bag or check back later.');
      const payload = { customer: form, paymentMethod: 'prepaid', items: lines.map(p => ({ id: p.id, quantity: p.quantity })), expectedTotal: total };
      const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
      const hash = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2,'0')).join('');
      let attempt = attemptRef.current;
      if (!attempt) { try { attempt = JSON.parse(sessionStorage.getItem(attemptKey) || 'null'); } catch {} }
      if (!attempt || attempt.hash !== hash || typeof attempt.requestId !== 'string') attempt = { hash, requestId: crypto.randomUUID() };
      attemptRef.current = attempt;
      try { sessionStorage.setItem(attemptKey, JSON.stringify(attempt)); } catch {}
      const response = await fetch('/api/checkout/create-order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, requestId: attempt.requestId }) });
      const data = await response.json();
      if (!response.ok) { if (data.restart === true) clearAttempt(); throw new Error(data.error || 'Could not prepare checkout.'); }
      type RzWindow = Window & { Razorpay?: new (options: Record<string, unknown>) => { open: () => void } };
      if (!(window as RzWindow).Razorpay) await new Promise<void>((resolve, reject) => { const script = document.createElement('script'); script.src = 'https://checkout.razorpay.com/v1/checkout.js'; script.onload = () => resolve(); script.onerror = () => reject(new Error('Could not load Razorpay checkout.')); document.body.appendChild(script); });
      const Rz = (window as RzWindow).Razorpay; if (!Rz) throw new Error('Razorpay checkout is unavailable. Please try again.');
      let callbackStarted = false;
      const checkout = new Rz({ key: data.keyId, amount: data.amount, currency: data.currency, name: 'Fashionyapa', description: 'Order payment', order_id: data.razorpayOrderId, prefill: { name: form.name, email: form.email, contact: form.phone }, notes: { order_number: data.orderNumber }, theme: { color: '#171717' }, handler: async (result: Record<string,string>) => {
        callbackStarted = true;
        setPendingPayment(String(data.orderNumber));
        try { sessionStorage.setItem(pendingKey, String(data.orderNumber)); } catch {}
        setNotice('Verifying payment securely. Do not pay again…');
        try {
          const verify = await fetch('/api/checkout/verify-payment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId: data.orderId, razorpay_order_id: result.razorpay_order_id, razorpay_payment_id: result.razorpay_payment_id, razorpay_signature: result.razorpay_signature }) });
          const verified = await verify.json();
          if (!verify.ok || verified.verified !== true) { setNotice(verified.error || 'Payment status is not confirmed yet. Track your order or contact support before paying again.'); unlock(); return; }
          try {
            const confirmation = { orderNumber: verified.orderNumber, customer: form, paymentMethod: 'prepaid', items: lines.map(p => ({ id: p.id, name: p.name, image: p.image, price: p.price, quantity: p.quantity })), subtotal, shipping, total: data.total, amountPaid: verified.amountPaid, confirmedAt: new Date().toISOString() };
            sessionStorage.setItem('fashionyapa_order_confirmation', JSON.stringify(confirmation));
            localStorage.removeItem(CART_STORAGE_KEY);
            sessionStorage.removeItem(pendingKey);
          } catch {}
          clearAttempt();
          window.location.href = '/order-confirmation?order=' + encodeURIComponent(verified.orderNumber);
        } catch { setNotice('Payment status could not be checked. Do not pay again. Track your order or contact support.'); unlock(); }
      }, modal: { ondismiss: () => { if (!callbackStarted) { setNotice('Payment window closed. You can retry this same checkout; if money was debited, contact support before retrying.'); unlock(); } } } });
      checkout.open();
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Checkout could not be started.'); unlock(); }
  }
  return <main className="checkout-page">
    <style jsx>{`
      .checkout-grid{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(320px,.8fr);gap:28px;align-items:start}
      .checkout-form{min-width:0}
      .checkout-summary{min-width:0;position:sticky;top:24px;align-self:start}
      .summary-item{display:grid;grid-template-columns:76px minmax(0,1fr);gap:14px;align-items:center}
      .summary-item img{width:76px;height:84px;object-fit:cover;border-radius:8px;background:#f3e9e3;display:block}
      .summary-item>div{min-width:0}
      .summary-item strong{display:block;overflow-wrap:anywhere;line-height:1.4}
      @media(max-width:900px){.checkout-grid{grid-template-columns:minmax(0,1fr)}.checkout-summary{position:static;grid-row:1}}
      @media(max-width:560px){.summary-item{grid-template-columns:64px minmax(0,1fr);gap:11px}.summary-item img{width:64px;height:72px}}
    `}</style>
    <header className="checkout-header"><Link href="/" className="checkout-brand"><img src="/images/fashionyapa-logo.webp" alt="Fashionyapa" /><span>FASHIONYAPA</span></Link><span><LockKeyhole size={15} /> Secure checkout setup</span></header>
    <div className="checkout-wrap"><Link href="/#products" className="checkout-back"><ArrowLeft size={15} /> Continue shopping</Link><div className="checkout-title"><p className="detail-eyebrow">ALMOST YOURS</p><h1>Checkout</h1><p>Share your delivery details and pay securely online.</p></div>
      {catalogStatus === 'loading' ? <div className="checkout-empty" role="status"><h2>Loading your bag…</h2></div> : catalogStatus === 'error' ? <div className="checkout-empty" role="alert"><h2>Unable to load your bag</h2><p>Please refresh and try again before paying.</p><Link href="/#products" className="detail-add-button">Return to store</Link></div> : !lines.length ? <div className="checkout-empty"><ShoppingBag size={35} /><h2>Your bag is empty</h2><p>{missingItems ? 'Items in your old bag are no longer available.' : 'Choose a Viral Combo to get started.'}</p>{missingItems && <button type="button" className="detail-add-button" onClick={removeMissing}>Remove unavailable items</button>}<Link href="/#products" className="detail-add-button">Explore combos <ArrowRight size={16} /></Link></div> : <div className="checkout-grid">
        <form className="checkout-form" onSubmit={submit}>
          <section className="checkout-card"><h2>1. Contact & delivery</h2><div className="checkout-fields">
            <label>Full name<input required autoComplete="name" value={form.name} onChange={e => update('name', e.target.value)} placeholder="Name on the delivery" /></label>
            <label>Email address<input required type="email" autoComplete="email" value={form.email} onChange={e => update('email', e.target.value)} placeholder="you@example.com" /></label>
            <label>Mobile number<input required type="tel" pattern="[0-9]{10}" maxLength={10} autoComplete="tel" value={form.phone} onChange={e => update('phone', e.target.value.replace(/\D/g, ''))} placeholder="10-digit mobile number" /></label>
            <label className="field-wide">Address<input required autoComplete="street-address" value={form.address} onChange={e => update('address', e.target.value)} placeholder="House / flat, street, landmark" /></label>
            <label>City<input required autoComplete="address-level2" value={form.city} onChange={e => update('city', e.target.value)} placeholder="City" /></label>
            <label>State<input required autoComplete="address-level1" value={form.state} onChange={e => update('state', e.target.value)} /></label>
            <label>PIN code<input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="postal-code" value={form.pincode} onChange={e => update('pincode', e.target.value.replace(/\D/g, ''))} placeholder="6-digit PIN" /></label>
          </div></section>
          <section className="checkout-card"><h2>2. Payment method</h2><div className="payment-option selected"><span><strong>Pay online (prepaid)</strong><small>Pay the full order amount online using Razorpay.</small></span><b>₹{total.toLocaleString('en-IN')}</b></div><p className="payment-disclaimer">Online payment opens Razorpay securely. Your order is confirmed only after server-side verification.</p></section>
          {cartIssue && <p className="checkout-notice" role="alert">{cartIssue} {missingItems ? <button type="button" onClick={removeMissing}>Remove unavailable items</button> : <Link href="/#products">Return to bag</Link>}</p>}
          <button className="place-order-button" type="submit" disabled={!!cartIssue || busy || !!pendingPayment}>{busy ? 'Processing securely…' : `Pay ₹${total.toLocaleString('en-IN')} securely`} <ArrowRight size={17} /></button>
          {pendingPayment && <div className="checkout-notice" role="alert"><p>Payment review required for order {pendingPayment}. Do not pay again until checked.</p><Link href="/track-order">Track your order</Link> <button type="button" disabled={busy} onClick={resetPending}>Start another checkout after support verification</button></div>}
          {notice && <p className="checkout-notice" role="status">{notice}</p>}
        </form>
        <aside className="checkout-summary"><h2>Your order</h2>{lines.map(p => <div className="summary-item" key={p.id}><img src={p.image || `/images/combos/combo-${p.id}/image-1.webp`} alt={p.name} onError={e => { const img = e.currentTarget; img.onerror = null; img.src = `/images/combos/combo-${p.id}/image-1.webp`; }} /><div><strong>{p.name}</strong><small>Qty: {p.quantity}</small><span>{p.price === null ? 'Price pending' : `₹${(p.price * p.quantity).toLocaleString('en-IN')}`}</span></div></div>)}<div className="summary-totals"><p><span>Subtotal</span><b>₹{subtotal.toLocaleString('en-IN')}</b></p><p><span>Shipping</span><b>{shipping ? `₹${shipping}` : 'FREE'}</b></p><p className="summary-grand"><span>Total</span><b>₹{total.toLocaleString('en-IN')}</b></p><p><span>Pay now</span><b>₹{total.toLocaleString('en-IN')}</b></p></div><div className="summary-note">Delivery estimate: 7–10 days<br />Free shipping on orders of ₹1,999 and above.</div></aside>
      </div>}
    </div>
  </main>;
}
