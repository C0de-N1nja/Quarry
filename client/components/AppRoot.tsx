'use client';

import React from 'react';
import { Toaster } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { QuarryShell } from './v2/QuarryShell';
import { CommandPaletteModal } from './modals/CommandPaletteModal';

export function AppRoot() {
  const { theme } = useQuarry();

  return (
    <>
      <QuarryShell />
      <CommandPaletteModal />
      <Toaster position="bottom-right" richColors theme={theme} />
    </>
  );
}
