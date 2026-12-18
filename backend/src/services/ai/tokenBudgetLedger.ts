export interface TokenLedgerSnapshot {
  budget: number;
  used: number;
  reserved: number;
  remaining: number;
}

type Reservation = { amount: number; status: 'RESERVED' | 'SETTLED' | 'RELEASED' };

/**
 * Small in-memory model of the database reservation protocol. It is used for
 * unit tests and documents the invariant enforced by TokenAccountingService:
 * used + outstanding reservations can never exceed the budget.
 */
export class TokenBudgetLedger {
  private used = 0;
  private reserved = 0;
  private readonly reservations = new Map<string, Reservation>();

  constructor(private readonly budget: number) {}

  reserve(amount: number, requestId: string): { ok: true; amount: number } | { ok: false; reason: string } {
    const existing = this.reservations.get(requestId);
    if (existing) {
      if (existing.status === 'RESERVED') return { ok: true, amount: existing.amount };
      return { ok: false, reason: 'request already completed' };
    }
    const requested = Math.max(0, Math.ceil(amount));
    if (this.used + this.reserved + requested > this.budget) {
      return { ok: false, reason: 'token budget exhausted' };
    }
    this.reservations.set(requestId, { amount: requested, status: 'RESERVED' });
    this.reserved += requested;
    return { ok: true, amount: requested };
  }

  settle(requestId: string, actualAmount: number): { ok: true } | { ok: false; reason: string } {
    const reservation = this.reservations.get(requestId);
    if (!reservation || reservation.status !== 'RESERVED') return { ok: false, reason: 'reservation not active' };
    const actual = Math.max(0, Math.ceil(actualAmount));
    if (actual > reservation.amount) return { ok: false, reason: 'actual usage exceeds reservation' };
    reservation.status = 'SETTLED';
    this.reserved -= reservation.amount;
    this.used += actual;
    return { ok: true };
  }

  release(requestId: string): { ok: true } | { ok: false; reason: string } {
    const reservation = this.reservations.get(requestId);
    if (!reservation || reservation.status !== 'RESERVED') return { ok: false, reason: 'reservation not active' };
    reservation.status = 'RELEASED';
    this.reserved -= reservation.amount;
    return { ok: true };
  }

  snapshot(): TokenLedgerSnapshot {
    return {
      budget: this.budget,
      used: this.used,
      reserved: this.reserved,
      remaining: Math.max(0, this.budget - this.used - this.reserved),
    };
  }
}
