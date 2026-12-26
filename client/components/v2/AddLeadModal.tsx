'use client';

import React, { useState } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { X, Link2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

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
      <Card className="w-full max-w-md shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 flex items-center justify-between border-b border-[var(--q-border)]">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-[var(--q-muted)]" />
            <h3 className="text-sm font-semibold text-[var(--q-ink)]">Add Lead Directly</h3>
          </div>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClose}>
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3">
          <p className="text-xs text-[var(--q-muted)]">
            Paste a Google Maps link, phone number (7+ digits), or business name to add it straight into your list.
          </p>
          <Input
            type="text"
            autoFocus
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="https://maps.google.com/... or +971 4 379 5388"
            className="text-sm"
          />
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={!input.trim() || isLoading} className="font-semibold">
              {isLoading ? 'Adding...' : 'Add Lead'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
