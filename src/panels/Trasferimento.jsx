import TransferView from '../components/TransferView';

/** Pannello Trasferimento ordinato: sceglie da sé partenza e arrivo (non usa la colonna dei dischi). */
export default function Trasferimento({ disks, refreshDisks }) {
  return (
    <main className="min-w-0 flex-1 overflow-y-auto px-8 py-6">
      <TransferView disks={disks} onRefreshDisks={refreshDisks} />
    </main>
  );
}
