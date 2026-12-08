'use client';

import React, { useState } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { X, Link2 } from 'lucide-react';

interface AddLeadModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function AddLeadModal({ isOpen, onClose }: AddLeadModalProps) {
  const { lookupProfile } = useQuarry();
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    setIsLoading(true);
    const res = await lookupProfile(input.trim());
    setIsLoading(false);
    if (res) {
      toast.success(`Added ${res.business_name} to Discover`);
      setInput('');
      onClose();
    } else {
      toast.error('Could not add lead');
    }
  };

  return (
    <div className="fixed inset-0 z-[1300] bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div
        className="w-full max-w-md rounded-xl shadow-2xl overflow-hidden"
        style={{ backgroundColor: 'var(--q-card)', border: '1px solid var(--q-border)' }}
      >
        <div
          className="px-5 py-3.5 flex items-center justify-between"
          style={{ borderBottom: '1px solid var(--q-border)' }}
        >
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4" style={{ color: 'var(--q-muted)' }} />
            <h3 className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>Add Lead Directly</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="q-btn h-7 px-2 rounded-[6px] text-xs"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3">
          <p className="text-xs" style={{ color: 'var(--q-muted)' }}>
            Paste a Google Maps link, phone number (7+ digits), or business name to add it straight into your list.
          </p>
          <input
            type="text"
            autoFocus
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="https://maps.google.com/... or +971 4 379 5388"
            className="q-input w-full h-9 px-3 rounded-[7px] text-sm outline-none"
          />
          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="q-btn h-8 px-3 rounded-[7px] text-xs font-medium">
              Cancel
            </button>
            <button
              type="submit"
              disabled={!input.trim() || isLoading}
              className="q-cta h-8 px-4 rounded-[7px] text-xs font-semibold disabled:opacity-50"
            >
              {isLoading ? 'Adding...' : 'Add Lead'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
