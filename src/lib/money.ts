// Money is integer paise everywhere. Format only at the edge.
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const inrPaise = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Whole rupees as "₹1,500"; an amount with paise keeps them ("₹1,500.50"), so nothing is shown rounded. */
export function formatPaise(paise: number): string {
  const p = Math.round(paise);
  return p % 100 === 0 ? inr.format(p / 100) : inrPaise.format(p / 100);
}
