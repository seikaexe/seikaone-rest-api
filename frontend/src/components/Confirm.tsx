import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from './Modal';

export interface ConfirmOptions {
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** true = tombol konfirmasi merah (tindakan menghapus). */
  danger?: boolean;
}
type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn>(async () => false);
export const useConfirm = () => useContext(ConfirmContext);

// Pengganti window.confirm dengan tampilan neobrutalism yang sama dengan modal lain.
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ options: ConfirmOptions; resolve: (v: boolean) => void } | null>(null);
  const confirm = useCallback<ConfirmFn>((options) => new Promise<boolean>((resolve) => setState({ options, resolve })), []);
  const done = (value: boolean) => { state?.resolve(value); setState(null); };
  const o = state?.options;
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal open={!!state} onClose={() => done(false)} label={o?.title ?? 'Konfirmasi'} neo>
        {o && (
          <>
            <div className={`neo-confirm-icon${o.danger ? ' is-danger' : ''}`} aria-hidden="true"><AlertTriangle size={26} strokeWidth={2.6} /></div>
            <h3 className="neo-confirm-title">{o.title}</h3>
            <div className="neo-confirm-msg">{o.message}</div>
            <div className="modal-actions neo-confirm-actions">
              <button className="btn btn-line" onClick={() => done(false)}>{o.cancelLabel ?? 'Batal'}</button>
              <button className={`btn ${o.danger ? 'btn-danger' : 'btn-dark'}`} onClick={() => done(true)}>{o.confirmLabel ?? 'Lanjut'}</button>
            </div>
          </>
        )}
      </Modal>
    </ConfirmContext.Provider>
  );
}
