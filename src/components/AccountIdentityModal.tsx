import { useState, type FormEvent } from 'react';
import { UserCheck, X } from 'lucide-react';
import { SYSTEM_NAME } from '../lib/memoryStore';
import type { UserIdentityProfile } from '../types/shamia';

interface AccountIdentityModalProps {
  identity: UserIdentityProfile;
  onSave: (next: UserIdentityProfile) => void;
  onClose: () => void;
}

const ADDRESS_PRESETS = ['Sir', 'Md Shabbir Mia', 'Shabbir', 'Mia'];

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
      fullName: fullName.trim() || 'Md Shabbir Mia',
      addressAs: addressAs.trim() || 'Sir',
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
              Profile Settings
            </h2>
            <p className="text-xs text-on-surface-muted mt-1">
              Manage your local account name and preferred form of address.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile dialog"
            className="min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center text-on-surface-muted hover:text-on-surface hover:bg-surface-variant"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <label htmlFor="profile-full-name" className="text-xs font-medium text-on-surface-secondary">
              Account Name
            </label>
            <input
              id="profile-full-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Md Shabbir Mia"
              className="min-h-[44px] px-3 py-2 rounded-xl bg-bg border border-outline-strong text-sm text-on-surface focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="profile-address-as" className="text-xs font-medium text-on-surface-secondary">
              How {SYSTEM_NAME} Addresses You
            </label>
            <input
              id="profile-address-as"
              type="text"
              value={addressAs}
              onChange={(e) => setAddressAs(e.target.value)}
              placeholder="Sir"
              className="min-h-[44px] px-3 py-2 rounded-xl bg-bg border border-outline-strong text-sm text-on-surface focus:outline-none focus:border-primary"
            />
            <div className="flex flex-wrap gap-2">
              {ADDRESS_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAddressAs(preset)}
                  className={`min-h-[36px] px-3 py-1 rounded-lg text-xs transition-colors ${
                    addressAs === preset
                      ? 'bg-primary-container text-primary-hover border border-primary/40'
                      : 'bg-surface-elevated text-on-surface-muted border border-outline hover:text-on-surface'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-outline">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-medium text-on-surface-muted hover:text-on-surface"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-4 py-2 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary-hover transition-colors inline-flex items-center gap-2"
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
