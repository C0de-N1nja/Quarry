'use client';

import React from 'react';
import { Toaster } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { ScannerWorkspace } from './scanner/ScannerWorkspace';
import { LeadsWorkspace } from './leads/LeadsWorkspace';
import { OutreachLoggerModal } from './modals/OutreachLoggerModal';
import { EmailSignatureModal } from './modals/EmailSignatureModal';
import { SettingsModal } from './modals/SettingsModal';
import { BulkOutreachModal } from './modals/BulkOutreachModal';
import { CommandPaletteModal } from './modals/CommandPaletteModal';
import { BusinessResearchModal } from './modals/BusinessResearchModal';

export function AppRoot() {
  const { activeWorkspace, theme } = useQuarry();

  return (
    <>
      {activeWorkspace === 'scanner' ? <ScannerWorkspace /> : <LeadsWorkspace />}
      <OutreachLoggerModal />
      <EmailSignatureModal />
      <SettingsModal />
      <BulkOutreachModal />
      <CommandPaletteModal />
      <BusinessResearchModal />
      <Toaster position="bottom-right" richColors theme={theme} />
    </>
  );
}
