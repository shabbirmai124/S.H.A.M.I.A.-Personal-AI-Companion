import { useState, type FormEvent } from 'react';
import { UserCheck, X } from 'lucide-react';
import { SYSTEM_NAME } from '../lib/memoryStore';
import type { UserIdentityProfile } from '../types/shamia';

interface AccountIdentityModalProps {
  identity: UserIdentityProfile;
  onSave: (next: UserIdentityProfile) => void;
  onClose: () => void;
}

export function AccountIdentityModal({
  identity,
  onSave,
  onClose,
}: AccountIdentityModalProps) {
  const [fullName, setFullName] = useState(identity.fullName);
  const [addressAs, setAddressAs] = useState(identity.addressAs);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSave({
      fullName: fullName.trim(),
      addressAs: addressAs.trim(),
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
      className="fixed inset-0 z-50 bg-bg/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-surface border border-outline-strong shadow-2xl p-6 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="account-modal-title"
              className="font-display text-lg font-semibold text-on-surface"
            >
              Local Profile
            </h2>
            <p className="text-xs text-on-surface-muted mt-1">
              Optional display name and form of address stored only in this browser.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile dialog"
            className="min-h-[48px] min-w-[48px] -mr-2 -mt-2 rounded-xl flex items-center justify-center text-on-surface-muted hover:text-on-surface hover:bg-surface-variant transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <label htmlFor="profile-full-name" className="text-xs font-medium text-on-surface-secondary">
              Display Name (optional)
            </label>
            <input
              id="profile-full-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Leave blank for default"
              className="min-h-[48px] px-3 py-2 rounded-xl bg-surface-elevated border border-outline text-sm text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="profile-address-as" className="text-xs font-medium text-on-surface-secondary">
              Preferred Greeting Name (optional)
            </label>
            <input
              id="profile-address-as"
              type="text"
              value={addressAs}
              onChange={(e) => setAddressAs(e.target.value)}
              placeholder={`How ${SYSTEM_NAME} greets you`}
              className="min-h-[48px] px-3 py-2 rounded-xl bg-surface-elevated border border-outline text-sm text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-outline">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] px-4 py-2 rounded-xl text-xs font-medium text-on-surface-muted hover:text-on-surface"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[48px] px-4 py-2 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary-hover transition-colors inline-flex items-center gap-2"
            >
              <UserCheck className="w-4 h-4" aria-hidden="true" />
              <span>Save Profile</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
