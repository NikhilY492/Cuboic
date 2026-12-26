import { useState } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import type { OrderType } from '@onomex/shared';
import { placeOrder } from '../api/orders';
import type { CartItem } from '../hooks/useCart';
import { getSessionId } from '../utils/session';
import './CheckoutPage.css';

interface LocationState {
    items: CartItem[];
    total: number;
    restaurantId: string;
    outletId?: string;
    tableId: string;
    tableLabel?: string;
    orderType?: OrderType;
    sessionId: string;
    customerId?: string;
    paymentStrategy?: 'PayPerOrder' | 'PayAtEnd';
}

const SESSION_ID = getSessionId();

export function CheckoutPage() {
    const location = useLocation();
    const navigate = useNavigate();
    const state = location.state as LocationState | null;

    const [notes, setNotes] = useState('');
    const [processing, setProcessing] = useState(false);
    const [error, setError] = useState('');

    if (!state || !state.items?.length) {
        return (
            <div className="checkout-page">
                <div className="checkout-empty">
                    <p>Your cart is empty.</p>
                    <Link to="/" className="btn btn-primary">← Back to Menu</Link>
                </div>
            </div>
        );
    }

    const {
        items,
        total,
        restaurantId,
        outletId,
        tableId,
        tableLabel,
        orderType,
        sessionId,
        customerId,
        paymentStrategy,
    } = state;

    const handlePlaceOrder = async () => {
        setError('');
        setProcessing(true);

        try {
            // ADR 0002: Payment status is server-authoritative; QR client orders start Pending
            // until settled at the counter or via a verified payment gateway webhook.
            const order = await placeOrder({
                restaurantId,
                outletId,
                tableId,
                orderType: orderType ?? 'DineIn',
                customerId,
                customerSessionId: sessionId ?? SESSION_ID,
                notes: notes.trim() || undefined,
                items: items.map(c => ({ itemId: c.item.id, quantity: c.quantity })),
            });

            localStorage.removeItem('onomex_cart');

            try {
                const stored = localStorage.getItem('onomex_active_orders');
                const prevOrders = stored ? JSON.parse(stored) : [];
                const newOrderSession = {
                    id: order.id,
                    time: Date.now(),
                    total: order.total ?? total,
                    itemCount: items.reduce((sum, c) => sum + c.quantity, 0),
                };
                localStorage.setItem(
                    'onomex_active_orders',
                    JSON.stringify([...prevOrders, newOrderSession]),
                );
            } catch (err) {
                console.error('Failed to log active order', err);
            }

            navigate(`/order/${order.id}`, { replace: true });
        } catch (err: unknown) {
            const msg = (err as { response?: { data?: { message?: string } } })
                ?.response?.data?.message;
            setError(msg ?? 'Failed to place order. Please try again.');
            setProcessing(false);
        }
    };

    return (
        <div className="checkout-page fade-in">
            <header className="checkout-header">
                <div className="container">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <Link
                            to={`/?r=${restaurantId}&t=${tableId}${outletId ? `&o=${outletId}` : ''}`}
                            className="checkout-back"
                        >
                            ← Menu
                        </Link>
                        {tableLabel && (
                            <div
                                className="table-tag"
                                style={{
                                    margin: 0,
                                    padding: '4px 8px',
                                    fontSize: '0.75rem',
                                    borderRadius: '4px',
                                    background: 'var(--surface2)',
                                    color: 'var(--text-muted)',
                                    fontWeight: 600,
                                }}
                            >
                                {tableLabel}
                            </div>
                        )}
                    </div>
                    <p className="checkout-brand">Onomex</p>
                </div>
            </header>

            <main className="container checkout-bento">
                <section className="bento-tile bento-tile--main fade-up">
                    <h2 className="bento-title">Your Order</h2>

                    <div className="bento-items-grid">
                        {items.map(c => (
                            <div key={c.item.id} className="bento-item">
                                <img
                                    src={
                                        c.item.image_url ||
                                        'https://images.unsplash.com/photo-1546069901-ba9599a7e63c'
                                    }
                                    alt={c.item.name}
                                    className="bento-item-img"
                                />
                                <div className="bento-item-info">
                                    <div className="bento-item-name">
                                        {c.item.name}{' '}
                                        <span className="bento-item-qty-inline">x{c.quantity}</span>
                                    </div>
                                </div>
                                <div className="bento-item-price">
                                    ₹{((Number(c.item.price) || 0) * (Number(c.quantity) || 1)).toFixed(2)}
                                </div>
                            </div>
                        ))}
                    </div>
                </section>

                <section className="bento-tile bento-totals fade-up" style={{ animationDelay: '0.1s' }}>
                    <div className="co-total-row">
                        <span>Items Subtotal</span>
                        <span>₹{total.toFixed(2)}</span>
                    </div>
                    <hr className="divider" style={{ margin: '12px 0' }} />
                    <div className="co-total-row co-total-grand">
                        <span>Order Subtotal</span>
                        <span>₹{total.toFixed(2)}</span>
                    </div>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '8px' }}>
                        Applicable taxes are calculated by the server upon submission.
                    </p>
                </section>

                <section className="bento-tile bento-notes fade-up" style={{ animationDelay: '0.15s' }}>
                    <h2 className="bento-title">Special Instructions (Optional)</h2>
                    <textarea
                        className="checkout-notes-input"
                        placeholder="e.g. Make it spicy, no onions, etc."
                        value={notes}
                        onChange={e => setNotes(e.target.value)}
                        maxLength={250}
                        rows={3}
                    />
                </section>

                <section className="bento-tile bento-payment fade-up" style={{ animationDelay: '0.2s' }}>
                    <h2 className="bento-title">Settlement</h2>
                    <div className="payment-toggle-grid single-option">
                        <div className="payment-toggle-btn active" style={{ cursor: 'default' }}>
                            <span className="toggle-icon">💵</span>
                            <div className="toggle-text">
                                <div className="toggle-label">
                                    {paymentStrategy === 'PayAtEnd'
                                        ? 'Pay at End of Visit'
                                        : 'Pay at Counter / Upon Serving'}
                                </div>
                                <div className="toggle-sub">
                                    Verified by counter cashier upon settlement
                                </div>
                            </div>
                        </div>
                    </div>
                </section>

                <section className="bento-action fade-up" style={{ animationDelay: '0.3s' }}>
                    {error && <div className="co-error">{error}</div>}

                    <button
                        className="btn btn-primary co-pay-btn bento-pay-btn"
                        onClick={handlePlaceOrder}
                        disabled={processing}
                    >
                        {processing ? (
                            <span className="co-processing">
                                <span className="co-spinner" />
                                Submitting…
                            </span>
                        ) : (
                            `Place Order • ₹${total.toFixed(2)}`
                        )}
                    </button>
                    <p className="co-secure-note">Server-verified order & session tracking</p>
                </section>
            </main>
        </div>
    );
}
