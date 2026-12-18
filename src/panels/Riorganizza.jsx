import Organizer from '../components/Organizer';
import { isEnabled } from './index';

/** Pannello Riorganizza: il disco e le cartelle escluse arrivano dal guscio dell'app. */
export default function Riorganizza({ disk, excludedKey, setBusy, go }) {
  return (
    <main className="min-w-0 flex-1 overflow-y-auto px-8 py-6">
      <Organizer disk={disk} resetKey={excludedKey} onBusy={setBusy} onOpenHistory={isEnabled('cronologia') ? () => go('cronologia') : undefined} />
    </main>
  );
}
