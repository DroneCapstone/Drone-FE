import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Eye, EyeOff, X } from "lucide-react";
import { ActionButton } from "../../../components/ui/ActionButton";
import { changePassword, ChangePasswordError } from "../services/changePassword";
import "./change-password.css";

/** Shared security panel content for Admin and Operator. */
export function ChangePasswordSection() {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <>
      <div className="account-password-row">
        <div>
          <strong>Password</strong>
          <p>Update the password for your account.</p>
        </div>
        <ActionButton variant="secondary" onClick={() => { setMessage(""); setOpen(true); }}>
          Change password
        </ActionButton>
      </div>
      {message && <p className="account-password-success" role="status">{message}</p>}
      {open && <ChangePasswordDialog onClose={() => setOpen(false)} onSuccess={() => {
        setOpen(false);
        setMessage("Password changed successfully.");
      }} />}
    </>
  );
}

function ChangePasswordDialog({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const submitLock = useRef(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);

  const close = () => { if (!submitLock.current) onClose(); };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitLock.current) return;
    setError("");
    if (!current || !next || !confirm) {
      setError("Please complete all password fields.");
      return;
    }
    if (next === current) {
      setError("The new password must be different from your current password.");
      return;
    }
    if (next !== confirm) {
      setError("New passwords do not match.");
      return;
    }
    submitLock.current = true;
    setPending(true);
    try {
      await changePassword(current, next, confirm);
      setCurrent("");
      setNext("");
      setConfirm("");
      onSuccess();
    } catch (cause) {
      setError(cause instanceof ChangePasswordError ? cause.message : "Unable to change password. Please try again.");
    } finally {
      submitLock.current = false;
      setPending(false);
    }
  };

  return (
    <dialog ref={dialogRef} aria-labelledby={titleId} className="account-password-dialog"
      onCancel={(event) => { event.preventDefault(); close(); }}>
      <form onSubmit={submit} aria-busy={pending}>
        <header className="account-password-header">
          <h2 id={titleId}>Change password</h2>
          <button className="account-password-icon" type="button" aria-label="Close change password" onClick={close} disabled={pending}><X size={18} /></button>
        </header>
        <div className="account-password-fields">
          <p>Enter your current password and choose a new password.</p>
          <PasswordField label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" disabled={pending} />
          <PasswordField label="New password" value={next} onChange={setNext} autoComplete="new-password" disabled={pending} />
          <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" disabled={pending} />
          {error && <p className="account-password-error" role="alert">{error}</p>}
        </div>
        <footer className="account-password-footer">
          <ActionButton variant="secondary" onClick={close} disabled={pending}>Cancel</ActionButton>
          <ActionButton type="submit" disabled={pending || !current || !next || !confirm}>{pending ? "Changing..." : "Change password"}</ActionButton>
        </footer>
      </form>
    </dialog>
  );
}

function PasswordField({ label, value, onChange, autoComplete, disabled }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  disabled: boolean;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className="account-password-field">
      <label htmlFor={id}>{label}</label>
      <div className="account-password-input">
        <input id={id} type={visible ? "text" : "password"} value={value} autoComplete={autoComplete}
          onChange={(event) => onChange(event.target.value)} required disabled={disabled} />
        <button type="button" className="account-password-icon" aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`}
          aria-pressed={visible} onClick={() => setVisible((prev) => !prev)} disabled={disabled}>
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </div>
  );
}
