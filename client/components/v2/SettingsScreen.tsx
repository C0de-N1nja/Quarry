'use client';

import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  CheckCircle2,
  Database,
  Download,
  Gauge,
  Globe,
  Loader2,
  Mail,
  Pencil,
  Plus,
  PlugZap,
  Power,
  ShieldCheck,
  Sparkles,
  Play,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { CustomSourceModal, type CustomProviderRecipe } from './CustomSourceModal';

interface BuiltInProvider {
  id: string;
  label: string;
  configured: boolean;
  host?: string | null;
  from?: string | null;
  used: number;
  limit: number;
  remaining: number;
  isCustom?: boolean;
}

interface CustomSmtpAccount {
  id: number;
  providerId: string;
  name: string;
  provider_preset: string;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  from_email: string;
  daily_limit: number;
  used_today: number;
  remaining: number;
  is_active: boolean;
  has_password: boolean;
}

const SMTP_PRESETS = [
  {
    id: 'resend',
    label: 'Resend',
    host: 'smtp.resend.com',
    port: 465,
    secure: true,
    daily_limit: 100,
    defaultUser: 'resend',
    hint: 'Set Username to "resend", Password to your Resend API key (re_...), and From Email to your verified domain.'
  },
  {
    id: 'mailjet',
    label: 'Mailjet',
    host: 'in-v3.mailjet.com',
    port: 587,
    secure: false,
    daily_limit: 200,
    defaultUser: '',
    hint: 'Paste your Mailjet API Key as Username, Secret Key as Password, and From Email as your verified sender.'
  },
  {
    id: 'gmail',
    label: 'Gmail',
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    daily_limit: 50,
    defaultUser: '',
    hint: 'Use a 16-character Google App Password (myaccount.google.com/apppasswords), not your normal password.'
  },
  {
    id: 'brevo',
    label: 'Brevo',
    host: 'smtp-relay.brevo.com',
    port: 587,
    secure: false,
    daily_limit: 300,
    defaultUser: '',
    hint: 'Paste your Brevo SMTP login email and SMTP key (Account -> SMTP & API). Set From Email to your verified sender.'
  },
  {
    id: 'zoho',
    label: 'Zoho',
    host: 'smtp.zoho.com',
    port: 465,
    secure: true,
    daily_limit: 100,
    defaultUser: '',
    hint: 'Use your Zoho email address and an App-Specific Password if 2FA is enabled.'
  },
  {
    id: 'outlook',
    label: 'Outlook',
    host: 'smtp.office365.com',
    port: 587,
    secure: false,
    daily_limit: 100,
    defaultUser: '',
    hint: 'Use your Microsoft 365 / Outlook email address and App Password.'
  },
  {
    id: 'sendgrid',
    label: 'SendGrid',
    host: 'smtp.sendgrid.net',
    port: 587,
    secure: false,
    daily_limit: 100,
    defaultUser: 'apikey',
    hint: 'Set Username to "apikey", Password to your SendGrid API key, and From Email to your verified sender.'
  },
  {
    id: 'custom',
    label: 'Custom SMTP',
    host: '',
    port: 587,
    secure: false,
    daily_limit: 100,
    defaultUser: '',
    hint: 'Enter any SMTP host, port, username, password, and daily sending cap.'
  }
] as const;

type SettingsTabId = 'email' | 'autopilot' | 'lead-sources' | 'integrations' | 'performance';

interface DirectoryProviderSummary {
  id: string;
  name: string;
  description: string;
  countries: string[];
  supportsSearch: boolean;
  supportsLookup: boolean;
  isCustom?: boolean;
}

interface SettingsScreenProps {
  initialTab?: SettingsTabId;
  initialTabNonce?: number;
  openAddSourceOnMount?: boolean;
}

export function SettingsScreen({
  initialTab,
  initialTabNonce,
  openAddSourceOnMount = false
}: SettingsScreenProps = {}) {
  const { notionApiKey, setNotionApiKey, previewBaseUrl, setPreviewBaseUrl } = useQuarry();
  const [keyDraft, setKeyDraft] = useState(notionApiKey);
  const [urlDraft, setUrlDraft] = useState(previewBaseUrl);
  const [providers, setProviders] = useState<BuiltInProvider[]>([]);
  const [combined, setCombined] = useState<{ used: number; limit: number; remaining: number } | null>(null);
  const [accounts, setAccounts] = useState<CustomSmtpAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);

  const [showForm, setShowForm] = useState(false);
  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab || 'email');
  const [dirProviders, setDirProviders] = useState<DirectoryProviderSummary[]>([]);
  const [customSources, setCustomSources] = useState<CustomProviderRecipe[]>([]);
  const [loadingSources, setLoadingSources] = useState(false);
  const [showCustomSourceModal, setShowCustomSourceModal] = useState(false);
  const [openImportInModal, setOpenImportInModal] = useState(false);
  const [testingSourceId, setTestingSourceId] = useState<string | null>(null);
  const [testNiche, setTestNiche] = useState('plumber');
  const [testCity, setTestCity] = useState('Austin');
  const [testResult, setTestResult] = useState<{ id: string; count: number; elapsedMs: number; sampleLeads: any[] } | null>(null);
  const [autopilot, setAutopilot] = useState<{
    enabled: boolean;
    autoFollowUps: boolean;
    autoNewOutreach: boolean;
    autoEnrich: boolean;
    autoGenerateLinks: boolean;
    strictVerified: boolean;
    dailyFollowUpCap: number;
    dailyNewCap: number;
    enrichBatchSize: number;
    digestEnabled: boolean;
    digestHour: number;
    digestEmail: string;
    telegramBotToken: string;
    telegramChatId: string;
    mobileUrl: string;
  }>({
    enabled: false,
    autoFollowUps: true,
    autoNewOutreach: false,
    autoEnrich: true,
    autoGenerateLinks: true,
    strictVerified: true,
    dailyFollowUpCap: 100,
    dailyNewCap: 50,
    enrichBatchSize: 20,
    digestEnabled: true,
    digestHour: 9,
    digestEmail: '',
    telegramBotToken: '',
    telegramChatId: '',
    mobileUrl: ''
  });
  const [autopilotQueue, setAutopilotQueue] = useState<Array<{
    id: string;
    country: string;
    city: string;
    niche: string;
    status: string;
    scrapedCount?: number;
    emailsFound?: number;
    auditedCount?: number;
    lastError?: string | null;
  }>>([]);
  const [autopilotHistory, setAutopilotHistory] = useState<any[]>([]);
  const [autopilotPreview, setAutopilotPreview] = useState<any>(null);
  const [previewingAutopilot, setPreviewingAutopilot] = useState(false);
  const [newTargetCountry, setNewTargetCountry] = useState('US');
  const [newTargetCity, setNewTargetCity] = useState('');
  const [newTargetNiche, setNewTargetNiche] = useState('Tree Service');
  const [autopilotLastRun, setAutopilotLastRun] = useState<any>(null);
  const [imapHost, setImapHost] = useState('imap.gmail.com');
  const [imapPort, setImapPort] = useState('993');
  const [imapUser, setImapUser] = useState('');
  const [imapPass, setImapPass] = useState('');
  const [imapHasPass, setImapHasPass] = useState(false);
  const [imapSaving, setImapSaving] = useState(false);
  const [imapSyncing, setImapSyncing] = useState(false);
  const [imapLastSync, setImapLastSync] = useState<any>(null);

  useEffect(() => {
    fetch('/api/settings/imap', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (d?.success && d.config) {
          setImapHost(d.config.host || 'imap.gmail.com');
          setImapPort(String(d.config.port || 993));
          setImapUser(d.config.user || '');
          setImapHasPass(Boolean(d.config.hasPassword));
          setImapLastSync(d.config.lastSync || null);
        }
      })
      .catch(() => {});
  }, []);

  const handleSaveImap = async (e: React.FormEvent) => {
    e.preventDefault();
    setImapSaving(true);
    try {
      const res = await fetch('/api/settings/imap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: imapHost.trim(),
          port: Number(imapPort) || 993,
          user: imapUser.trim(),
          ...(imapPass.trim() ? { pass: imapPass.trim() } : {}),
          enabled: true
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) throw new Error(data.error || 'Could not save IMAP settings');
      setImapPass('');
      setImapHasPass(Boolean(data.config?.hasPassword));
      toast.success('Incoming email reply settings saved');
    } catch (err: any) {
      toast.error(err?.message || 'Could not save IMAP settings');
    } finally {
      setImapSaving(false);
    }
  };

  const handleSyncImapNow = async () => {
    setImapSyncing(true);
    try {
      const res = await fetch('/api/settings/imap/sync', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) throw new Error(data.error || 'IMAP sync failed');
      setImapLastSync(data);
      toast.success(`Synced inbox: ${data.matched || 0} new ${data.matched === 1 ? 'reply' : 'replies'} (${data.checked || 0} checked)`);
    } catch (err: any) {
      toast.error(err?.message || 'IMAP sync failed');
    } finally {
      setImapSyncing(false);
    }
  };
  const [savingAutopilot, setSavingAutopilot] = useState(false);
  const [runningAutopilot, setRunningAutopilot] = useState(false);
  const [sendingTestDigest, setSendingTestDigest] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [perfPreset, setPerfPreset] = useState<'eco' | 'balanced' | 'turbo'>('balanced');
  const [hwProfile, setHwProfile] = useState<{
    cpuCores: number;
    totalMemoryGb: number;
    recommendedMapsConcurrency: number;
    recommendedOsintConcurrency: number;
    recommendedAuditConcurrency: number;
  } | null>(null);
  const [savingPerf, setSavingPerf] = useState(false);

  useEffect(() => {
    fetch('/api/settings', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        const p = d?.hardware?.preset || d?.settings?.performance_preset;
        if (p === 'eco' || p === 'balanced' || p === 'turbo') setPerfPreset(p);
        if (d?.hardware) setHwProfile(d.hardware);
      })
      .catch(() => {});

    fetch('/api/settings/autopilot', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (d?.config) setAutopilot(prev => ({ ...prev, ...d.config }));
        if (Array.isArray(d?.queue)) setAutopilotQueue(d.queue);
        if (Array.isArray(d?.runHistory)) setAutopilotHistory(d.runHistory);
        if (d?.lastRun) setAutopilotLastRun(d.lastRun);
      })
      .catch(() => {});
  }, []);

  const handleSaveAutopilot = async (patchOverride?: Partial<typeof autopilot> & { queue?: typeof autopilotQueue }) => {
    const next = patchOverride ? { ...autopilot, ...patchOverride } : autopilot;
    setSavingAutopilot(true);
    try {
      const res = await fetch('/api/settings/autopilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...next, queue: patchOverride?.queue ?? autopilotQueue })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Failed to save Autopilot settings');
      if (data.config) setAutopilot(prev => ({ ...prev, ...data.config }));
      if (Array.isArray(data.queue)) setAutopilotQueue(data.queue);
      if (Array.isArray(data.runHistory)) setAutopilotHistory(data.runHistory);
      toast.success(next.enabled ? 'Autopilot saved (Active)' : 'Autopilot settings saved');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save Autopilot settings');
    } finally {
      setSavingAutopilot(false);
    }
  };

  const handleAddQueueTarget = () => {
    if (!newTargetCity.trim() || !newTargetNiche.trim()) {
      toast.info('Enter both a City and Niche.');
      return;
    }
    const nextQueue = [
      ...autopilotQueue,
      {
        id: `ap_${Date.now()}`,
        country: newTargetCountry.trim(),
        city: newTargetCity.trim(),
        niche: newTargetNiche.trim(),
        status: 'queued'
      }
    ];
    setAutopilotQueue(nextQueue);
    setNewTargetCity('');
    void handleSaveAutopilot({ queue: nextQueue });
  };

  const handleRemoveQueueTarget = (id: string) => {
    const nextQueue = autopilotQueue.filter(q => q.id !== id);
    setAutopilotQueue(nextQueue);
    void handleSaveAutopilot({ queue: nextQueue });
  };

  const handlePreviewAutopilot = async () => {
    setPreviewingAutopilot(true);
    try {
      const res = await fetch('/api/settings/autopilot/preview', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Preview failed');
      setAutopilotPreview(data.result || null);
      toast.success(`Dry run ready: ${data.result?.plannedFollowUps || 0} follow-ups, ${data.result?.plannedNew || 0} new emails queued.`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to preview Autopilot cycle');
    } finally {
      setPreviewingAutopilot(false);
    }
  };

  const handleRunAutopilotNow = async () => {
    setRunningAutopilot(true);
    try {
      const res = await fetch('/api/settings/autopilot/run-now', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Autopilot cycle failed');
      if (data.lastRun) setAutopilotLastRun(data.lastRun);
      if (Array.isArray(data.queue)) setAutopilotQueue(data.queue);
      if (Array.isArray(data.runHistory)) setAutopilotHistory(data.runHistory);
      const r = data.result || {};
      toast.success(`Cycle done: ${r.followUpsSent || 0} follow-ups, ${r.newSent || 0} new sent, ${r.audited || 0} audited, ${r.enriched || 0} emails found`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to run Autopilot cycle');
    } finally {
      setRunningAutopilot(false);
    }
  };

  const handleSendTestDigest = async () => {
    setSendingTestDigest(true);
    try {
      await handleSaveAutopilot();
      const res = await fetch('/api/settings/autopilot/test-digest', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Test digest failed');
      const via = Array.isArray(data.result?.sentVia) ? data.result.sentVia : [];
      if (via.length === 0) {
        toast.info('Set a Digest Email or Telegram Bot Token + Chat ID first.');
      } else {
        toast.success(`Test digest sent via ${via.join(' + ')}`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to send test digest');
    } finally {
      setSendingTestDigest(false);
    }
  };

  const handlePerfChange = async (next: 'eco' | 'balanced' | 'turbo') => {
    setSavingPerf(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ performance_preset: next })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Failed to save speed mode');
      setPerfPreset(next);
      if (data.hardware) setHwProfile(data.hardware);
      toast.success(`Speed mode set to ${next.charAt(0).toUpperCase() + next.slice(1)}`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update speed mode');
    } finally {
      setSavingPerf(false);
    }
  };
  const [preset, setPreset] = useState<string>('gmail');
  const [name, setName] = useState('');
  const [host, setHost] = useState('smtp.gmail.com');
  const [port, setPort] = useState('465');
  const [secure, setSecure] = useState(true);
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [fromEmail, setFromEmail] = useState('');
  const [dailyLimit, setDailyLimit] = useState('50');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testingId, setTestingId] = useState<number | null>(null);

  useEffect(() => {
    setKeyDraft(notionApiKey);
    setUrlDraft(previewBaseUrl);
  }, [notionApiKey, previewBaseUrl]);

  const loadEmailConfig = async () => {
    setLoadingAccounts(true);
    try {
      const [pRes, aRes] = await Promise.all([
        fetch('/api/templates/email-providers', { cache: 'no-store' }),
        fetch('/api/templates/smtp-accounts', { cache: 'no-store' })
      ]);
      const pJson = pRes.ok ? await pRes.json() : null;
      const aJson = aRes.ok ? await aRes.json() : null;
      if (Array.isArray(pJson?.providers)) setProviders(pJson.providers);
      if (pJson?.combined) setCombined(pJson.combined);
      if (Array.isArray(aJson?.accounts)) setAccounts(aJson.accounts);
    } catch {
      // Keep quiet on initial transient errors
    } finally {
      setLoadingAccounts(false);
    }
  };

  useEffect(() => {
    loadEmailConfig();
  }, []);

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
    if (openAddSourceOnMount) {
      setOpenImportInModal(false);
      setShowCustomSourceModal(true);
    }
  }, [initialTab, initialTabNonce, openAddSourceOnMount]);

  const loadLeadSources = async () => {
    setLoadingSources(true);
    try {
      const [allRes, customRes] = await Promise.all([
        fetch('/api/search/providers', { cache: 'no-store' }),
        fetch('/api/search/providers/custom', { cache: 'no-store' })
      ]);
      const allJson = allRes.ok ? await allRes.json() : null;
      const customJson = customRes.ok ? await customRes.json() : null;
      if (Array.isArray(allJson?.providers)) setDirProviders(allJson.providers);
      if (Array.isArray(customJson?.providers)) setCustomSources(customJson.providers);
    } catch {
      // Leave previous state intact on transient error
    } finally {
      setLoadingSources(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'lead-sources') {
      loadLeadSources();
    }
  }, [activeTab]);

  const handleTestCustomSource = async (source: CustomProviderRecipe) => {
    setTestingSourceId(source.id);
    const tid = toast.loading(`Testing "${source.name}"...`);
    try {
      const res = await fetch(`/api/search/providers/custom/${encodeURIComponent(source.id)}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ niche: testNiche.trim() || 'plumber', city: testCity.trim() || 'Austin', limit: 5 })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Test failed');
      setTestResult({
        id: source.id,
        count: data.count || 0,
        elapsedMs: data.elapsedMs || 0,
        sampleLeads: Array.isArray(data.sampleLeads) ? data.sampleLeads : []
      });
      toast.success(`${source.name}: ${data.count || 0} leads in ${((data.elapsedMs || 0) / 1000).toFixed(1)}s`, { id: tid });
    } catch (err: any) {
      toast.error(err?.message || 'Test failed', { id: tid });
    } finally {
      setTestingSourceId(null);
    }
  };

  const handleExportRecipe = (source: CustomProviderRecipe) => {
    const cleanRecipe = {
      name: source.name,
      description: source.description || '',
      endpoint_template: source.endpoint_template,
      method: source.method || 'GET',
      headers: source.headers || {},
      list_path: source.list_path,
      field_map: source.field_map,
      countries: source.countries || ['*'],
      niches: source.niches || ['*']
    };
    const blob = new Blob([JSON.stringify(cleanRecipe, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${source.id || 'custom-source'}.quarry-source.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(`Exported "${source.name}" recipe JSON`);
  };

  const handleToggleCustomSource = async (source: CustomProviderRecipe) => {
    const nextActive = !source.is_active;
    try {
      const res = await fetch(`/api/search/providers/custom/${encodeURIComponent(source.id)}/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: nextActive })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        throw new Error(data.error || 'Could not update source');
      }
      setCustomSources(prev => prev.map(s => (s.id === source.id ? { ...s, is_active: nextActive } : s)));
      toast.success(`${source.name} ${nextActive ? 'enabled' : 'disabled'}`);
    } catch (err: any) {
      toast.error(err?.message || 'Could not update source');
    }
  };

  const handleDeleteCustomSource = async (source: CustomProviderRecipe) => {
    if (!window.confirm(`Delete custom lead source "${source.name}"?`)) return;
    try {
      const res = await fetch(`/api/search/providers/custom/${encodeURIComponent(source.id)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not delete source');
      if (testResult?.id === source.id) setTestResult(null);
      toast.success(`Deleted "${source.name}"`);
      await loadLeadSources();
    } catch (err: any) {
      toast.error(err?.message || 'Delete failed');
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setNotionApiKey(keyDraft);
    setPreviewBaseUrl(urlDraft);
    toast.success('Settings saved');
  };

  const applyPreset = (presetId: string) => {
    const p = SMTP_PRESETS.find(x => x.id === presetId) || SMTP_PRESETS[0];
    setPreset(p.id);
    setHost(p.host);
    setPort(String(p.port));
    setSecure(p.secure);
    setDailyLimit(String(p.daily_limit));
    const isDefaultLabel = !name.trim() || SMTP_PRESETS.some(x => name.trim() === `${x.label} Inbox`);
    if (!editingId && isDefaultLabel) {
      setName(p.id === 'custom' ? '' : `${p.label} Inbox`);
    }
    const isDefaultUser = !user.trim() || user.trim() === 'apikey' || user.trim() === 'resend';
    if (!editingId && isDefaultUser) {
      setUser(p.defaultUser);
    }
  };

  const openAddForm = () => {
    setEditingId(null);
    setPreset('gmail');
    setName('');
    setHost('smtp.gmail.com');
    setPort('465');
    setSecure(true);
    setUser('');
    setPass('');
    setFromEmail('');
    setDailyLimit('50');
    setShowForm(true);
  };

  const openEditForm = (a: CustomSmtpAccount) => {
    setEditingId(a.id);
    setPreset(a.provider_preset || 'custom');
    setName(a.name);
    setHost(a.host);
    setPort(String(a.port));
    setSecure(a.secure);
    setUser(a.user);
    setPass('');
    setFromEmail(a.from_email || '');
    setDailyLimit(String(a.daily_limit));
    setShowForm(true);
  };

  const handleTestForm = async () => {
    setTesting(true);
    const tid = toast.loading('Testing SMTP connection...');
    try {
      const res = await fetch('/api/templates/smtp-accounts/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingId ?? undefined,
          host: host.trim(),
          port: Number(port) || 587,
          secure,
          user: user.trim(),
          pass: pass.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'SMTP verification failed');
      toast.success(`Connection OK (${data.host}:${data.port})`, { id: tid });
    } catch (err: any) {
      toast.error(err?.message || 'Connection failed', { id: tid });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !host.trim() || !user.trim()) {
      toast.error('Label, host, and username are required');
      return;
    }
    if (!editingId && !pass.trim()) {
      toast.error('SMTP password / API key is required');
      return;
    }
    setSaving(true);
    try {
      const url = editingId ? `/api/templates/smtp-accounts/${editingId}` : '/api/templates/smtp-accounts';
      const method = editingId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          provider_preset: preset,
          host: host.trim(),
          port: Number(port) || 587,
          secure,
          user: user.trim(),
          pass: pass.trim(),
          from_email: fromEmail.trim(),
          daily_limit: Number(dailyLimit) || 50
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not save account');
      toast.success(editingId ? `Updated "${name.trim()}"` : `Added "${name.trim()}" to Auto email rotation`);
      setShowForm(false);
      setEditingId(null);
      setPass('');
      await loadEmailConfig();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save account');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (a: CustomSmtpAccount) => {
    try {
      const res = await fetch(`/api/templates/smtp-accounts/${a.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: !a.is_active })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not update account');
      toast.success(!a.is_active ? `Activated "${a.name}"` : `Paused "${a.name}"`);
      await loadEmailConfig();
    } catch (err: any) {
      toast.error(err?.message || 'Update failed');
    }
  };

  const handleTestSaved = async (a: CustomSmtpAccount) => {
    setTestingId(a.id);
    const tid = toast.loading(`Testing ${a.name}...`);
    try {
      const res = await fetch('/api/templates/smtp-accounts/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: a.id })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'SMTP verification failed');
      toast.success(`${a.name} connected!`, { id: tid });
    } catch (err: any) {
      toast.error(err?.message || 'Connection failed', { id: tid });
    } finally {
      setTestingId(null);
    }
  };

  const handleDeleteAccount = async (a: CustomSmtpAccount) => {
    if (!window.confirm(`Delete email account "${a.name}"?`)) return;
    try {
      const res = await fetch(`/api/templates/smtp-accounts/${a.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not delete account');
      toast.success(`Deleted "${a.name}"`);
      await loadEmailConfig();
    } catch (err: any) {
      toast.error(err?.message || 'Delete failed');
    }
  };

  const builtIns = providers.filter(p => !p.isCustom);
  const activePresetMeta = SMTP_PRESETS.find(p => p.id === preset) || SMTP_PRESETS[5];

  return (
    <div className="max-w-5xl grid grid-cols-1 md:grid-cols-[200px_1fr] gap-5 items-start">
      {/* Left Vertical Settings Nav (Kole Jain 2-pane pattern) */}
      <nav className="space-y-0.5 md:sticky md:top-4">
        <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
          Workspace
        </div>
        {([
          { id: 'email', label: 'Sending Email', icon: Mail },
          { id: 'autopilot', label: 'Autopilot', icon: Sparkles },
          { id: 'lead-sources', label: 'Lead Sources', icon: Database },
          { id: 'integrations', label: 'Integrations', icon: Globe },
          { id: 'performance', label: 'Performance', icon: Gauge }
        ] as const).map(item => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={cn(
                'w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer text-left border',
                active
                  ? 'bg-[var(--q-card)] border-[var(--q-border)] shadow-xs text-[var(--q-ink)] font-semibold'
                  : 'border-transparent text-[var(--q-muted)] font-medium hover:bg-[var(--q-surface)]/70 hover:text-[var(--q-ink)]'
              )}
            >
              <Icon className={cn('w-3.5 h-3.5 shrink-0', active ? 'text-[var(--q-ink)]' : 'text-[var(--q-muted)]')} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right Settings Content Pane */}
      <div className="space-y-4 min-w-0">
      {activeTab === 'autopilot' && (
      <Card className="overflow-hidden">
        <div className="p-5 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--q-border)]">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-[var(--q-ink)]">Quarry Autopilot</h3>
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--q-border)] bg-[var(--q-surface)] text-[var(--q-body)]">
                <span className={cn('w-1.5 h-1.5 rounded-full', autopilot.enabled ? 'bg-[var(--q-ok)]' : 'bg-[var(--q-border-strong)]')} />
                {autopilot.enabled ? 'Active (every 15m)' : 'Off'}
              </span>
            </div>
            <p className="text-xs mt-0.5 text-[var(--q-muted)]">
              Hands-free email follow-ups during each lead&apos;s local 9 AM to 5 PM window, idle-only website checks &amp; finding emails, and a daily mobile summary. Never auto-sends cold WhatsApp or social DMs.
            </p>
          </div>
          <Button
            size="sm"
            variant={autopilot.enabled ? 'secondary' : 'default'}
            disabled={savingAutopilot}
            onClick={() => handleSaveAutopilot({ enabled: !autopilot.enabled })}
            className="font-semibold shrink-0"
          >
            <Power className="w-3.5 h-3.5" />
            <span>{autopilot.enabled ? 'Turn Off' : 'Turn On Autopilot'}</span>
          </Button>
        </div>

        <div className="divide-y divide-[var(--q-border)]">
          {/* Target City / Country / Niche Queue */}
          <div className="px-5 py-4 space-y-3">
            <div>
              <div className="text-xs font-semibold text-[var(--q-ink)]">Target Queue (Scrape &rarr; Fast Emails &rarr; Audit Emailed Only &rarr; Send All Emailed)</div>
              <div className="text-[11px] text-[var(--q-muted)]">Add cities to run hands-free. Stage 3 audits only leads with emails; Stage 4 emails all leads with valid emails (weak, healthy, or no-website).</div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-[120px_1fr_1fr_auto] gap-2">
              <Input
                value={newTargetCountry}
                onChange={(e) => setNewTargetCountry(e.target.value)}
                placeholder="US"
                className="h-8"
              />
              <Input
                value={newTargetCity}
                onChange={(e) => setNewTargetCity(e.target.value)}
                placeholder="City (e.g. Tampa Bay)"
                className="h-8"
              />
              <Input
                value={newTargetNiche}
                onChange={(e) => setNewTargetNiche(e.target.value)}
                placeholder="Niche (e.g. Tree Service)"
                className="h-8"
              />
              <Button size="sm" variant="secondary" onClick={handleAddQueueTarget} className="h-8 shrink-0">
                Add
              </Button>
            </div>
            {autopilotQueue.length > 0 && (
              <div className="rounded-lg border border-[var(--q-border)] divide-y divide-[var(--q-border)] overflow-hidden">
                {autopilotQueue.map((q) => (
                  <div key={q.id} className="px-3 py-2 flex items-center justify-between gap-2 text-[11px] bg-[var(--q-card)]">
                    <div className="min-w-0 truncate">
                      <span className="font-semibold text-[var(--q-ink)]">{q.niche}</span>
                      <span className="text-[var(--q-muted)]"> · {q.city}{q.country ? `, ${q.country}` : ''}</span>
                      {q.lastError && <span className="text-[var(--q-danger)] ml-2">{q.lastError}</span>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-1.5 py-0.5 rounded bg-[var(--q-surface)] border border-[var(--q-border)] font-mono text-[10px] text-[var(--q-ink)]">
                        {q.status}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveQueueTarget(q.id)}
                        className="text-[var(--q-muted)] hover:text-[var(--q-danger)] cursor-pointer text-[11px]"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-[var(--q-ink)]">Auto New Outreach (All Emailed Leads)</div>
              <div className="text-[11px] text-[var(--q-muted)]">Sends 1st emails to every lead with a valid email (weak, healthy, or no-website), respecting your daily cap.</div>
            </div>
            <input
              type="checkbox"
              checked={autopilot.autoNewOutreach}
              onChange={(e) => setAutopilot(p => ({ ...p, autoNewOutreach: e.target.checked }))}
              className="w-4 h-4 accent-[var(--q-accent)] cursor-pointer shrink-0"
            />
          </div>

          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-[var(--q-ink)]">Auto Email Follow-Ups (Local Business Hours)</div>
              <div className="text-[11px] text-[var(--q-muted)]">Sends due Msg 2 / Msg 3 / Hot-Open emails across your active SMTP rotation only when the lead is between 9 AM and 5 PM local time.</div>
            </div>
            <input
              type="checkbox"
              checked={autopilot.autoFollowUps}
              onChange={(e) => setAutopilot(p => ({ ...p, autoFollowUps: e.target.checked }))}
              className="w-4 h-4 accent-[var(--q-accent)] cursor-pointer shrink-0"
            />
          </div>

          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-[var(--q-ink)]">Strict Verified Emails Only</div>
              <div className="text-[11px] text-[var(--q-muted)]">Skips risky, unknown, and catch-all addresses automatically to protect your SMTP sender accounts.</div>
            </div>
            <input
              type="checkbox"
              checked={autopilot.strictVerified}
              onChange={(e) => setAutopilot(p => ({ ...p, strictVerified: e.target.checked }))}
              className="w-4 h-4 accent-[var(--q-accent)] cursor-pointer shrink-0"
            />
          </div>

          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-[var(--q-ink)]">Auto Generate Preview Links</div>
              <div className="text-[11px] text-[var(--q-muted)]">Creates matching preview URLs before sending when a niche template is configured.</div>
            </div>
            <input
              type="checkbox"
              checked={autopilot.autoGenerateLinks}
              onChange={(e) => setAutopilot(p => ({ ...p, autoGenerateLinks: e.target.checked }))}
              className="w-4 h-4 accent-[var(--q-accent)] cursor-pointer shrink-0"
            />
          </div>

          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-[var(--q-ink)]">Idle-Only Auto Audit &amp; Find Details</div>
              <div className="text-[11px] text-[var(--q-muted)]">Advances your Target Queue (Scrape &rarr; Fast Emails &rarr; Audit Emailed Only) whenever no manual scan is running.</div>
            </div>
            <input
              type="checkbox"
              checked={autopilot.autoEnrich}
              onChange={(e) => setAutopilot(p => ({ ...p, autoEnrich: e.target.checked }))}
              className="w-4 h-4 accent-[var(--q-accent)] cursor-pointer shrink-0"
            />
          </div>

          <div className="px-5 py-4 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <div className="text-xs font-semibold text-[var(--q-ink)] mb-1">Daily Follow-Up Cap</div>
              <Input
                type="number"
                min={0}
                max={1000}
                value={autopilot.dailyFollowUpCap}
                onChange={(e) => setAutopilot(p => ({ ...p, dailyFollowUpCap: Number(e.target.value) || 0 }))}
                className="h-8 font-mono"
              />
            </div>
            <div>
              <div className="text-xs font-semibold text-[var(--q-ink)] mb-1">Daily New Email Cap</div>
              <Input
                type="number"
                min={0}
                max={1000}
                value={autopilot.dailyNewCap}
                onChange={(e) => setAutopilot(p => ({ ...p, dailyNewCap: Number(e.target.value) || 0 }))}
                className="h-8 font-mono"
              />
            </div>
            <div>
              <div className="text-xs font-semibold text-[var(--q-ink)] mb-1">Mobile / Tailscale Quarry URL</div>
              <Input
                type="text"
                value={autopilot.mobileUrl}
                onChange={(e) => setAutopilot(p => ({ ...p, mobileUrl: e.target.value }))}
                placeholder="http://quarry:3000"
                className="h-8 font-mono"
              />
            </div>
          </div>

          <div className="px-5 py-4 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-[var(--q-ink)]">Daily Mobile Digest</div>
                <div className="text-[11px] text-[var(--q-muted)]">Sends a morning summary of sent emails, replies waiting, and hot preview opens to your email or Telegram.</div>
              </div>
              <input
                type="checkbox"
                checked={autopilot.digestEnabled}
                onChange={(e) => setAutopilot(p => ({ ...p, digestEnabled: e.target.checked }))}
                className="w-4 h-4 accent-[var(--q-accent)] cursor-pointer shrink-0"
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <div className="text-[11px] font-medium text-[var(--q-muted)] mb-1">Digest Email</div>
                <Input
                  type="email"
                  value={autopilot.digestEmail}
                  onChange={(e) => setAutopilot(p => ({ ...p, digestEmail: e.target.value }))}
                  placeholder="you@yourdomain.com"
                  className="h-8"
                />
              </div>
              <div>
                <div className="text-[11px] font-medium text-[var(--q-muted)] mb-1">Telegram Bot Token (Optional)</div>
                <Input
                  type="password"
                  value={autopilot.telegramBotToken}
                  onChange={(e) => setAutopilot(p => ({ ...p, telegramBotToken: e.target.value }))}
                  placeholder="123456:ABC..."
                  className="h-8 font-mono"
                />
              </div>
              <div>
                <div className="text-[11px] font-medium text-[var(--q-muted)] mb-1">Telegram Chat ID (Optional)</div>
                <Input
                  type="text"
                  value={autopilot.telegramChatId}
                  onChange={(e) => setAutopilot(p => ({ ...p, telegramChatId: e.target.value }))}
                  placeholder="e.g. 987654321"
                  className="h-8 font-mono"
                />
              </div>
            </div>
          </div>

          {autopilotPreview && (
            <div className="px-5 py-3 bg-[var(--q-ok-soft)]/50 text-[11px] text-[var(--q-ink)] space-y-1">
              <div className="font-semibold">Dry Run Preview (0 emails sent):</div>
              <div className="tabular-nums text-[var(--q-muted)]">
                Planned follow-ups: <strong className="text-[var(--q-ink)]">{autopilotPreview.plannedFollowUps || 0}</strong> ·{' '}
                Planned new emailed leads: <strong className="text-[var(--q-ink)]">{autopilotPreview.plannedNew || 0}</strong>
                {Array.isArray(autopilotPreview.notes) && autopilotPreview.notes.length > 0 ? ` · ${autopilotPreview.notes[0]}` : ''}
              </div>
            </div>
          )}

          {autopilotHistory.length > 0 && (
            <div className="px-5 py-3 bg-[var(--q-surface)]/70 space-y-1.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">Recent Autopilot Runs</div>
              <div className="space-y-1 max-h-36 overflow-y-auto text-[11px] tabular-nums">
                {autopilotHistory.slice(0, 5).map((h, i) => (
                  <div key={i} className="flex flex-wrap items-center justify-between gap-2 text-[var(--q-muted)]">
                    <span>
                      {new Date(h.at).toLocaleString()}:{' '}
                      <strong className="text-[var(--q-ink)]">{(h.followUpsSent || 0) + (h.newSent || 0)} sent</strong>{' '}
                      ({h.followUpsSent || 0} FU, {h.newSent || 0} new) · {h.enriched || 0} emails · {h.audited || 0} audited · {h.repliesSynced || 0} replies
                    </span>
                    {Array.isArray(h.notes) && h.notes.length > 0 && (
                      <span className="truncate max-w-xs">{h.notes[0]}</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--q-border)] bg-[var(--q-canvas)]/60">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" disabled={previewingAutopilot} onClick={handlePreviewAutopilot}>
              {previewingAutopilot && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Preview Next Cycle</span>
            </Button>
            <Button variant="outline" size="sm" disabled={runningAutopilot} onClick={handleRunAutopilotNow}>
              {runningAutopilot ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>Run Cycle Now</span>
            </Button>
            <Button variant="outline" size="sm" disabled={sendingTestDigest} onClick={handleSendTestDigest}>
              {sendingTestDigest ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
              <span>Send Test Digest</span>
            </Button>
          </div>
          <Button size="sm" disabled={savingAutopilot} onClick={() => handleSaveAutopilot()} className="font-semibold">
            {savingAutopilot && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Save Autopilot</span>
          </Button>
        </div>
      </Card>
      )}

      {activeTab === 'lead-sources' && (
      <Card className="p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[var(--q-ink)]">Lead Sources</h3>
            <p className="text-xs mt-0.5 text-[var(--q-muted)] max-w-xl">
              Add any public JSON, JSON-LD, or Next.js business directory by pasting a search URL. Saved sources use declarative JSON recipes (zero arbitrary code) and appear immediately in Find Leads.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setOpenImportInModal(true);
                setShowCustomSourceModal(true);
              }}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import JSON</span>
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setOpenImportInModal(false);
                setShowCustomSourceModal(true);
              }}
              className="font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add source from URL</span>
            </Button>
          </div>
        </div>

        {/* Built-in Sources */}
        <div className="space-y-2 pt-3 border-t border-[var(--q-border)]">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
            Built-in Sources
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 rounded-lg border border-[var(--q-border)] overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-[var(--q-border)]">
            <div className="px-3.5 py-3 flex items-center justify-between gap-2 bg-[var(--q-card)]">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--q-ink)]">Google Maps</div>
                <div className="text-[11px] text-[var(--q-muted)] truncate mt-0.5">
                  Sector-by-sector local business discovery with ratings and reviews
                </div>
              </div>
              <Badge variant="default" className="text-[10px] shrink-0">Built-in</Badge>
            </div>
            {dirProviders.filter(p => !p.isCustom && p.supportsSearch).map(p => (
              <div key={p.id} className="px-3.5 py-3 flex items-center justify-between gap-2 bg-[var(--q-card)]">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--q-ink)]">{p.name}</div>
                  <div className="text-[11px] text-[var(--q-muted)] truncate mt-0.5">
                    {p.description}
                  </div>
                </div>
                <Badge variant="default" className="text-[10px] shrink-0">Built-in</Badge>
              </div>
            ))}
          </div>
        </div>

        {/* Custom Sources */}
        <div className="space-y-2.5 pt-3 border-t border-[var(--q-border)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
              Custom Sources ({customSources.length})
            </div>
            {customSources.length > 0 && (
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--q-muted)]">
                <span>Test with:</span>
                <Input
                  type="text"
                  value={testNiche}
                  onChange={(e) => setTestNiche(e.target.value)}
                  placeholder="keyword"
                  className="h-7 w-28 text-[11px]"
                />
                <Input
                  type="text"
                  value={testCity}
                  onChange={(e) => setTestCity(e.target.value)}
                  placeholder="city"
                  className="h-7 w-28 text-[11px]"
                />
              </div>
            )}
          </div>

          {loadingSources ? (
            <div className="py-4 text-center text-xs text-[var(--q-muted)]">
              Loading lead sources...
            </div>
          ) : customSources.length > 0 ? (
            <div className="rounded-lg border border-[var(--q-border)] overflow-hidden divide-y divide-[var(--q-border)] bg-[var(--q-card)]">
              {customSources.map(src => {
                const countriesLabel = Array.isArray(src.countries) && src.countries.length > 0 && src.countries[0] !== '*'
                  ? src.countries.join(', ')
                  : 'Global';
                return (
                  <div key={src.id} className={cn('px-3.5 py-3 space-y-2.5 hover:bg-[var(--q-surface)]/35 transition-colors', !src.is_active && 'opacity-65')}>
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="min-w-0 space-y-0.5 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-[var(--q-ink)]">{src.name}</span>
                          <span className="text-[11px] text-[var(--q-muted)]">{countriesLabel}</span>
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[10px] font-medium text-[var(--q-ink)]">
                            <span className={cn('w-1.5 h-1.5 rounded-full', src.is_active ? 'bg-[var(--q-ok)]' : 'bg-[var(--q-muted)]')} />
                            {src.is_active ? 'Enabled' : 'Disabled'}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono truncate text-[var(--q-muted)]">
                          {src.endpoint_template}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          variant={src.is_active ? 'outline' : 'secondary'}
                          size="xs"
                          onClick={() => handleToggleCustomSource(src)}
                          title={src.is_active ? 'Disable source' : 'Enable source'}
                        >
                          <span>{src.is_active ? 'Disable' : 'Enable'}</span>
                        </Button>
                        <Button
                          variant="outline"
                          size="xs"
                          disabled={testingSourceId === src.id}
                          onClick={() => handleTestCustomSource(src)}
                        >
                          {testingSourceId === src.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
                          <span>Test</span>
                        </Button>
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => handleExportRecipe(src)}
                          title="Export declarative JSON recipe"
                        >
                          <Download className="w-3 h-3" />
                          <span>Export JSON</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-[var(--q-muted)] hover:text-rose-600"
                          onClick={() => handleDeleteCustomSource(src)}
                          title="Delete source"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>

                    {testResult?.id === src.id && (
                      <div className="rounded-lg p-2.5 bg-[var(--q-surface)]/75 border border-[var(--q-border)] text-[11px] space-y-1.5">
                        <div className="flex items-center justify-between text-[var(--q-ink)] font-medium">
                          <span>
                            Test returned {testResult.count} sample lead{testResult.count === 1 ? '' : 's'} ({(testResult.elapsedMs / 1000).toFixed(1)}s)
                          </span>
                          <button
                            type="button"
                            onClick={() => setTestResult(null)}
                            className="text-[var(--q-muted)] hover:text-[var(--q-ink)] cursor-pointer"
                          >
                            Dismiss
                          </button>
                        </div>
                        {testResult.sampleLeads.length > 0 && (
                          <div className="divide-y divide-[var(--q-border)]/60">
                            {testResult.sampleLeads.slice(0, 5).map((l, idx) => (
                              <div key={idx} className="py-1 flex items-center justify-between gap-2 text-[var(--q-muted)]">
                                <span className="font-medium text-[var(--q-ink)] truncate">{l.business_name}</span>
                                <span className="font-mono shrink-0">{l.phone || l.website || l.city || '-'}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-lg p-4 text-xs bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-muted)]">
              No custom lead sources added yet. Click <strong>Add source from URL</strong> to discover a public directory search endpoint, or <strong>Import JSON</strong> to load a shared recipe.
            </div>
          )}
        </div>
      </Card>
      )}

      {activeTab === 'integrations' && (
      <Card className="overflow-hidden">
        <form onSubmit={handleSave}>
          <div className="p-5 border-b border-[var(--q-border)]">
            <h3 className="text-sm font-semibold text-[var(--q-ink)]">Notion &amp; Dynamic Preview Links</h3>
            <p className="text-xs mt-0.5 text-[var(--q-muted)]">
              Sync leads to Notion and serve unique 14-day expiring previews via Vercel.
            </p>
          </div>

          <div className="divide-y divide-[var(--q-border)]">
            <div className="px-5 py-4 grid grid-cols-1 md:grid-cols-[1fr_320px] gap-3 items-center">
              <div>
                <div className="text-xs font-semibold text-[var(--q-ink)]">Notion API Key (Optional Override)</div>
                <div className="text-[11px] text-[var(--q-muted)]">Uses server/.env by default when left blank</div>
              </div>
              <Input
                type="password"
                value={keyDraft}
                onChange={(e) => setKeyDraft(e.target.value)}
                placeholder="ntn_..."
                className="font-mono h-8"
              />
            </div>

            <div className="px-5 py-4 grid grid-cols-1 md:grid-cols-[1fr_320px] gap-3 items-center">
              <div>
                <div className="text-xs font-semibold text-[var(--q-ink)]">Preview Base URL</div>
                <div className="text-[11px] text-[var(--q-muted)]">Your Vercel deployment serving dynamic templates</div>
              </div>
              <Input
                type="text"
                value={urlDraft}
                onChange={(e) => setUrlDraft(e.target.value)}
                placeholder="https://your-preview-site.vercel.app"
                className="font-mono h-8"
              />
            </div>
          </div>

          <div className="px-5 py-3 flex justify-end border-t border-[var(--q-border)] bg-[var(--q-canvas)]/60">
            <Button type="submit" size="sm" className="font-semibold">
              Save Changes
            </Button>
          </div>
        </form>
      </Card>
      )}

      {/* Sending Email Manager */}
      {activeTab === 'email' && (
      <>
      <Card className="p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[var(--q-ink)]">
              Sending Email
            </h3>
            <p className="text-xs mt-0.5 text-[var(--q-muted)] max-w-xl">
              Resend and Mailjet are built-in via <code>.env</code>. Plug in Gmail, Brevo, Zoho, Outlook, SendGrid, or custom SMTP below to scale daily quota automatically.
            </p>
          </div>
          <Button size="sm" onClick={openAddForm} className="font-semibold shrink-0">
            <Plus className="w-3.5 h-3.5" />
            <span>Add Email Account</span>
          </Button>
        </div>

        {/* Combined Capacity Summary */}
        {combined && (
          <div className="rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs bg-[var(--q-surface)]/70 border border-[var(--q-border)]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--q-ink)]">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--q-muted)]" />
              <span>Total daily Auto capacity (UTC)</span>
            </span>
            <span className="font-mono tabular-nums font-semibold text-[var(--q-ink)]">
              {combined.used} / {combined.limit} used
              <span className="ml-1.5 font-normal text-[var(--q-muted)]">({combined.remaining} left)</span>
            </span>
          </div>
        )}

        {/* Built-in .env Providers */}
        {builtIns.length > 0 && (
          <div className="space-y-2 pt-3 border-t border-[var(--q-border)]">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
              Built-in Providers (.env)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 rounded-lg border border-[var(--q-border)] overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-[var(--q-border)]">
              {builtIns.map(p => (
                <div
                  key={p.id}
                  className="px-3.5 py-3 flex items-center justify-between gap-2 bg-[var(--q-card)]"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--q-ink)]">
                      {p.label}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums truncate text-[var(--q-muted)] mt-0.5">
                      {p.configured ? `${p.used}/${p.limit} used today` : 'Add API key in .env'}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[10.5px] font-medium text-[var(--q-ink)] shrink-0">
                    <span className={cn('w-1.5 h-1.5 rounded-full', p.configured ? 'bg-[var(--q-ok)]' : 'bg-[var(--q-border-strong)]')} />
                    {p.configured ? 'Ready' : 'Optional'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Custom Sending Email List */}
        <div className="space-y-2 pt-3 border-t border-[var(--q-border)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
              Custom Accounts ({accounts.length})
            </div>
            <span className="text-[10.5px] text-[var(--q-muted)]">
              Auto-bounce sync polls primary .env Resend / Mailjet keys
            </span>
          </div>

          {loadingAccounts ? (
            <div className="py-4 text-center text-xs text-[var(--q-muted)]">
              Loading email accounts...
            </div>
          ) : accounts.length > 0 ? (
            <div className="rounded-lg border border-[var(--q-border)] overflow-hidden divide-y divide-[var(--q-border)] bg-[var(--q-card)]">
              {accounts.map(a => (
                <div
                  key={a.id}
                  className={cn(
                    'px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5 hover:bg-[var(--q-surface)]/45 transition-colors',
                    !a.is_active && 'opacity-60'
                  )}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-semibold text-[var(--q-ink)]">{a.name}</span>
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-surface)] text-[10px] font-mono uppercase font-medium text-[var(--q-muted)]">
                        {a.provider_preset}
                      </span>
                      <span className="text-[10.5px] font-mono tabular-nums text-[var(--q-muted)]">
                        {a.used_today}/{a.daily_limit} today
                      </span>
                    </div>
                    <div className="text-[11px] font-mono truncate text-[var(--q-muted)]">
                      {a.from_email || a.user} · {a.host}:{a.port}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button variant="outline" size="xs" disabled={testingId === a.id} onClick={() => handleTestSaved(a)}>
                      {testingId === a.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <PlugZap className="w-3 h-3" />}
                      <span>Test</span>
                    </Button>
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => handleToggleActive(a)}
                      title={a.is_active ? 'Pause account' : 'Activate account'}
                      className="gap-1.5 font-medium"
                    >
                      <span className={cn('w-1.5 h-1.5 rounded-full', a.is_active ? 'bg-[var(--q-ok)]' : 'bg-[var(--q-border-strong)]')} />
                      <span>{a.is_active ? 'Active' : 'Paused'}</span>
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-[var(--q-muted)] hover:text-[var(--q-ink)]" onClick={() => openEditForm(a)} title="Edit account">
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-[var(--q-muted)] hover:text-rose-600"
                      onClick={() => handleDeleteAccount(a)}
                      title="Delete account"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-lg p-3.5 text-xs bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-muted)]">
              No custom accounts added yet. Click <strong>Add Email Account</strong> to plug in Gmail, Brevo, Zoho, Outlook, SendGrid, or your own SMTP server. Passwords stay locally in your SQLite database and are never exposed back to the browser.
            </div>
          )}
        </div>

        {/* Add / Edit Inline Form */}
        {showForm && (
          <form onSubmit={handleSaveAccount} className="rounded-xl p-4 space-y-3 bg-[var(--q-surface)] border border-[var(--q-border-strong)]">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-[var(--q-ink)]">
                {editingId ? 'Edit Email Account' : 'Add Custom Email Account'}
              </div>
              <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setShowForm(false)} aria-label="Close form">
                <X className="w-3.5 h-3.5" />
              </Button>
            </div>

            {/* 1-Click Presets */}
            <div className="flex flex-wrap gap-1.5">
              {SMTP_PRESETS.map(p => (
                <Button
                  key={p.id}
                  variant={preset === p.id ? 'default' : 'secondary'}
                  size="xs"
                  onClick={() => applyPreset(p.id)}
                  className="rounded-full font-semibold"
                >
                  {p.label}
                </Button>
              ))}
            </div>

            <p className="text-[11px] text-[var(--q-muted)]">
              {activePresetMeta.hint}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wide mb-1 text-[var(--q-muted)]">
                  Account Label
                </label>
                <Input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. My Gmail or Brevo Backup"
                  className="h-8 bg-[var(--q-card)]"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wide mb-1 text-[var(--q-muted)]">
                  From Email (Optional)
                </label>
                <Input
                  type="text"
                  value={fromEmail}
                  onChange={(e) => setFromEmail(e.target.value)}
                  placeholder="Your Name <you@domain.com>"
                  className="h-8 font-mono bg-[var(--q-card)]"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wide mb-1 text-[var(--q-muted)]">
                  SMTP Host
                </label>
                <Input
                  type="text"
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="smtp.gmail.com"
                  className="h-8 font-mono bg-[var(--q-card)]"
                />
              </div>
              <div className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wide mb-1 text-[var(--q-muted)]">
                    Port
                  </label>
                  <Input
                    type="number"
                    value={port}
                    onChange={(e) => {
                      const v = e.target.value;
                      setPort(v);
                      setSecure(Number(v) === 465);
                    }}
                    className="h-8 font-mono bg-[var(--q-card)]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wide mb-1 text-[var(--q-muted)]">
                    Daily Cap
                  </label>
                  <Input
                    type="number"
                    min={1}
                    max={5000}
                    value={dailyLimit}
                    onChange={(e) => setDailyLimit(e.target.value)}
                    className="h-8 font-mono bg-[var(--q-card)]"
                  />
                </div>
                <label className="h-8 px-2 rounded-lg inline-flex items-center gap-1.5 text-[11px] font-medium cursor-pointer text-[var(--q-ink)] border border-[var(--q-border)] bg-[var(--q-card)]">
                  <input type="checkbox" checked={secure} onChange={(e) => setSecure(e.target.checked)} className="accent-[var(--q-ink)]" />
                  <span>SSL</span>
                </label>
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wide mb-1 text-[var(--q-muted)]">
                  SMTP Username / Email
                </label>
                <Input
                  type="text"
                  value={user}
                  onChange={(e) => setUser(e.target.value)}
                  placeholder="you@gmail.com or apikey"
                  className="h-8 font-mono bg-[var(--q-card)]"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wide mb-1 text-[var(--q-muted)]">
                  {editingId ? 'New Password / API Key (leave blank to keep)' : 'App Password / API Key'}
                </label>
                <Input
                  type="password"
                  value={pass}
                  onChange={(e) => setPass(e.target.value)}
                  placeholder={editingId ? '••••••••' : 'Paste app password or SMTP key'}
                  className="h-8 font-mono bg-[var(--q-card)]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <Button variant="secondary" size="sm" disabled={testing} onClick={handleTestForm}>
                {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlugZap className="w-3.5 h-3.5" />}
                <span>Test Connection</span>
              </Button>
              <Button type="submit" size="sm" disabled={saving} className="font-semibold">
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{editingId ? 'Save Account' : 'Add Account'}</span>
              </Button>
            </div>
          </form>
        )}
      </Card>

      <Card className="overflow-hidden">
        <div className="px-5 py-4 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--q-border)]">
          <div>
            <h3 className="text-sm font-semibold text-[var(--q-ink)]">Incoming Email Replies (IMAP)</h3>
            <p className="text-xs mt-0.5 text-[var(--q-muted)]">
              Connect Gmail (or any IMAP inbox) so real replies from your leads appear inside Messages -&gt; Replies.
            </p>
          </div>
          <Button variant="outline" size="xs" disabled={imapSyncing} onClick={handleSyncImapNow}>
            {imapSyncing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
            <span>{imapSyncing ? 'Syncing...' : 'Sync Now'}</span>
          </Button>
        </div>
        <form onSubmit={handleSaveImap} className="p-5 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-medium block mb-1 text-[var(--q-muted)]">IMAP Host</label>
              <Input value={imapHost} onChange={e => setImapHost(e.target.value)} placeholder="imap.gmail.com" className="h-8 font-mono" />
            </div>
            <div>
              <label className="text-[11px] font-medium block mb-1 text-[var(--q-muted)]">Port</label>
              <Input value={imapPort} onChange={e => setImapPort(e.target.value)} placeholder="993" className="h-8 font-mono" />
            </div>
            <div>
              <label className="text-[11px] font-medium block mb-1 text-[var(--q-muted)]">Email Address</label>
              <Input value={imapUser} onChange={e => setImapUser(e.target.value)} placeholder="you@gmail.com" className="h-8 font-mono" />
            </div>
            <div>
              <label className="text-[11px] font-medium block mb-1 text-[var(--q-muted)]">
                App Password {imapHasPass ? '(saved)' : ''}
              </label>
              <Input type="password" value={imapPass} onChange={e => setImapPass(e.target.value)} placeholder={imapHasPass ? 'Leave blank to keep saved password' : '16-char Gmail App Password'} className="h-8 font-mono" />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-[var(--q-muted)]">
              {imapLastSync?.at
                ? `Last sync: ${imapLastSync.matched || 0} matched (${imapLastSync.checked || 0} checked)`
                : 'Stored locally in SQLite and never sent back to the browser.'}
            </span>
            <Button type="submit" size="sm" disabled={imapSaving} className="font-semibold">
              {imapSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Save IMAP</span>
            </Button>
          </div>
        </form>
      </Card>
      </>
      )}

      {/* Adaptive Speed & Performance Mode */}
      {activeTab === 'performance' && (
      <Card className="p-5 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--q-ink)]">Speed &amp; Performance</h3>
          <p className="text-xs mt-0.5 text-[var(--q-muted)]">
            Automatically scales to any laptop or desktop CPU/RAM. Switch modes based on whether you are multitasking.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {([
            { id: 'eco', label: 'Eco', desc: 'Gentle on RAM/battery (best for older laptops or multitasking)' },
            { id: 'balanced', label: 'Balanced', desc: 'Auto-tuned to your CPU cores and free RAM (recommended)' },
            { id: 'turbo', label: 'Turbo', desc: 'Maximum safe parallel workers for fastest scans and audits' }
          ] as const).map(opt => {
            const active = perfPreset === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={savingPerf}
                onClick={() => handlePerfChange(opt.id)}
                className={cn(
                  'text-left rounded-xl p-3.5 transition-colors border cursor-pointer disabled:opacity-60',
                  active
                    ? 'bg-[var(--q-accent-soft)] border-[var(--q-accent)] shadow-xs'
                    : 'bg-[var(--q-surface)]/60 border-[var(--q-border)] hover:bg-[var(--q-surface)]'
                )}
              >
                <div className="text-xs font-semibold flex items-center justify-between gap-2 text-[var(--q-ink)]">
                  <span>{opt.label}</span>
                  {active && <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-accent)] shrink-0" />}
                </div>
                <div className="text-[11px] mt-1 leading-snug text-[var(--q-muted)]">
                  {opt.desc}
                </div>
              </button>
            );
          })}
        </div>

        {hwProfile && (
          <div className="pt-2 border-t border-[var(--q-border)] text-[11px] font-mono tabular-nums text-[var(--q-muted)]">
            {hwProfile.cpuCores} cores · {hwProfile.totalMemoryGb}GB RAM · Maps {hwProfile.recommendedMapsConcurrency} · Find Details {hwProfile.recommendedOsintConcurrency} · Audit {hwProfile.recommendedAuditConcurrency} workers
          </div>
        )}
      </Card>
      )}
      </div>

      <CustomSourceModal
        isOpen={showCustomSourceModal}
        onClose={() => setShowCustomSourceModal(false)}
        openImportOnMount={openImportInModal}
        onSaved={() => {
          loadLeadSources();
        }}
      />
    </div>
  );
}
