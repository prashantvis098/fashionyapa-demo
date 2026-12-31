'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Check } from 'lucide-react';
import { CART_STORAGE_KEY } from '@/lib/products';

export default function AddToCartButton({ productId, disabled, stock }: { productId: number; disabled: boolean; stock?: number }) {
  const [added, setAdded] = useState(false);
  const [message, setMessage] = useState('');
  const router = useRouter();
  const limit = Math.min(20, stock ?? 20);
  const unavailable = disabled || limit === 0;
  function add() {
    if (unavailable || added) return;
    let cart: number[] = [];
    try {
      const stored = JSON.parse(localStorage.getItem(CART_STORAGE_KEY) || '[]');
      if (Array.isArray(stored)) cart = stored.filter((id) => Number.isInteger(id));
      if (cart.filter((id) => id === productId).length >= limit) {
        setMessage(`Only ${limit} available per order.`);
        return;
      }
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify([...cart, productId]));
    } catch {
      setMessage('Unable to update your bag. Please refresh and try again.');
      return;
    }
    setMessage('');
    setAdded(true);
    window.setTimeout(() => router.push('/checkout'), 350);
  }
  return <><button className="detail-add-button" type="button" onClick={add} disabled={unavailable || added}>{limit === 0 ? 'Out of Stock' : disabled ? 'Price Pending' : added ? <>Added <Check size={17} /></> : <>Add to Bag <ArrowRight size={17} /></>}</button>{message && <p role="status" className="detail-pending">{message}</p>}</>;
}
