import { ReceptionToday } from './ReceptionToday';

// Shell is static; data comes from /api/reception/today (cached by the service worker for no-signal use).
export default function ReceptionHome() {
  return <ReceptionToday />;
}
