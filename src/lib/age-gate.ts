// The 18+ confirmation: the visitor's choice is kept in this browser (localStorage) for a year.
export const ageGateKey = 'age-confirmed';
export const ageGateDays = 365;

/** Whether a stored confirmation (an ISO date) still holds at `now`. */
export function ageConfirmationValid(stored: string | null | undefined, now = Date.now(), days = ageGateDays): boolean {
  const at = Date.parse(String(stored ?? ''));
  return Number.isFinite(at) && at <= now && now - at < days * 864e5;
}
