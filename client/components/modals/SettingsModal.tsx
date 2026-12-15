'use client';

import React, { useState, useEffect } from 'react';
import { useQuarry } from '@/context/QuarryContext';
import { X, Settings, Server, Shield, Check, Cpu, KeyRound, Globe } from 'lucide-react';

export function SettingsModal() {
  const {
    isSettingsModalOpen,
    setIsSettingsModalOpen,
    notionApiKey,
    setNotionApiKey,
    previewBaseUrl,
    setPreviewBaseUrl
  } = useQuarry();

  const [backendUrl, setBackendUrl] = useState('http://localhost:5000');
  const [useScraplingStealth, setUseScraplingStealth] = useState(true);
  const [concurrencyWorkers, setConcurrencyWorkers] = useState(8);
  const [localNotionKey, setLocalNotionKey] = useState(notionApiKey);
  const [localPreviewBase, setLocalPreviewBase] = useState(previewBaseUrl);
  const [notionStatus, setNotionStatus] = useState<{
    configured: boolean;
    previewSigningConfigured: boolean;
    tokenSource?: string;
  } | null>(null);
  const [isSaved, setIsSaved] = useState(false);

  useEffect(() => {
    setLocalNotionKey(notionApiKey);
    setLocalPreviewBase(previewBaseUrl);
  }, [notionApiKey, previewBaseUrl, isSettingsModalOpen]);

  useEffect(() => {
    if (!isSettingsModalOpen) return;
    const headers: Record<string, string> = {};
    if (localNotionKey.trim()) headers['x-notion-key'] = localNotionKey.trim();
    fetch('/api/notion/status', { headers })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data && data.success) {
          setNotionStatus({
            configured: Boolean(data.configured),
            previewSigningConfigured: Boolean(data.previewSigningConfigured),
            tokenSource: data.tokenSource
          });
        }
      })
      .catch(() => {});
  }, [isSettingsModalOpen, localNotionKey]);

  if (!isSettingsModalOpen) return null;

  const handleSave = () => {
    setNotionApiKey(localNotionKey);
    setPreviewBaseUrl(localPreviewBase);
    setIsSaved(true);
    setTimeout(() => {
      setIsSaved(false);
      setIsSettingsModalOpen(false);
    }, 900);
  };

  return (
    <div className="fixed inset-0 z-[1000] bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#0c0c0c] border border-[#1c1c1c] rounded-3xl p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[#171717]">
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-violet-400" />
            <h3 className="text-sm font-bold text-white tracking-tight uppercase">Settings & Integrations</h3>
          </div>
          <button
            type="button"
            onClick={() => setIsSettingsModalOpen(false)}
            className="p-1 rounded-lg text-[#7e7e7e] hover:text-white hover:bg-[#171717] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Notion & Preview Pipeline Section */}
        <div className="space-y-3 p-3.5 rounded-2xl bg-[#050505] border border-[#171717] text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase tracking-[1.4px] text-violet-300 font-bold">
              Notion CRM & Preview Pipeline
            </span>
            {notionStatus && (
              <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                notionStatus.configured
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                  : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
              }`}>
                {notionStatus.configured ? `Connected (${notionStatus.tokenSource})` : 'Local Fallback'}
              </span>
            )}
          </div>

          <div>
            <label className="text-[10px] font-mono uppercase text-[#7e7e7e] flex items-center gap-1.5 mb-1">
              <KeyRound className="w-3 h-3 text-violet-400" /> Notion Integration Token (Optional UI Override):
            </label>
            <input
              type="password"
              value={localNotionKey}
              onChange={(e) => setLocalNotionKey(e.target.value)}
              placeholder="ntn_... or secret_... (or set NOTION_API_KEY in .env)"
              className="w-full bg-[#0c0c0c] border border-[#171717] rounded-xl px-3 py-1.5 text-white outline-none font-mono text-xs placeholder-[#7e7e7e]"
            />
          </div>

          <div>
            <label className="text-[10px] font-mono uppercase text-[#7e7e7e] flex items-center gap-1.5 mb-1">
              <Globe className="w-3 h-3 text-emerald-400" /> Vercel Preview Base URL:
            </label>
            <input
              type="text"
              value={localPreviewBase}
              onChange={(e) => setLocalPreviewBase(e.target.value)}
              placeholder="https://your-preview-site.vercel.app"
              className="w-full bg-[#0c0c0c] border border-[#171717] rounded-xl px-3 py-1.5 text-white outline-none font-mono text-xs"
            />
          </div>

          {notionStatus && (
            <p className="text-[10px] text-[#7e7e7e]">
              Preview Token Signing: <strong className={notionStatus.previewSigningConfigured ? 'text-emerald-400' : 'text-amber-300'}>
                {notionStatus.previewSigningConfigured ? 'AES-256-GCM Active (?token=)' : 'Plain Fallback (?businessId=)'}
              </strong>
            </p>
          )}
        </div>

        {/* Hardware & Engine Options */}
        <div className="space-y-3.5 text-xs">
          <div>
            <label className="text-[10px] font-mono uppercase text-[#7e7e7e] flex items-center gap-1.5 mb-1">
              <Server className="w-3.5 h-3.5 text-emerald-400" /> Quarry Backend API Endpoint:
            </label>
            <input
              type="text"
              value={backendUrl}
              onChange={(e) => setBackendUrl(e.target.value)}
              className="w-full bg-[#050505] border border-[#171717] rounded-xl px-3 py-1.5 text-white outline-none font-mono text-xs"
            />
            <p className="text-[10px] text-[#7e7e7e] mt-1">
              Proxies /api requests directly to Quarry&apos;s Express server on port 5000.
            </p>
          </div>

          <div>
            <label className="text-[10px] font-mono uppercase text-[#7e7e7e] flex items-center gap-1.5 mb-1">
              <Cpu className="w-3.5 h-3.5 text-indigo-400" /> Multi-Thread Hardware Workers:
            </label>
            <input
              type="number"
              min={1}
              max={32}
              value={concurrencyWorkers}
              onChange={(e) => setConcurrencyWorkers(Number(e.target.value))}
              className="w-full bg-[#050505] border border-[#171717] rounded-xl px-3 py-1.5 text-white outline-none font-mono text-xs"
            />
          </div>

          <div className="pt-2 border-t border-[#141414]">
            <label className="flex items-center justify-between cursor-pointer select-none">
              <span className="flex items-center gap-2 text-[#cfcfcf]">
                <Shield className="w-3.5 h-3.5 text-emerald-400" />
                <span>Stealth Scrapling Anti-Bot Engine</span>
              </span>
              <input
                type="checkbox"
                checked={useScraplingStealth}
                onChange={(e) => setUseScraplingStealth(e.target.checked)}
                className="rounded border-[#171717] bg-[#050505] text-emerald-500 focus:ring-0"
              />
            </label>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#171717]">
          <button
            type="button"
            onClick={() => setIsSettingsModalOpen(false)}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-[#8a8a8a] hover:text-white"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-5 py-2 rounded-xl bg-violet-500 hover:bg-violet-400 text-white text-xs font-bold transition-all flex items-center gap-1.5 shadow-md"
          >
            {isSaved ? <Check className="w-3.5 h-3.5 text-white" /> : null}
            <span>{isSaved ? 'Saved Settings' : 'Save Configuration'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
