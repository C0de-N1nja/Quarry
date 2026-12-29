'use client';

import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Globe,
  Loader2,
  SlidersHorizontal,
  Upload,
  X
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export interface CustomProviderRecipe {
  id: string;
  name: string;
  description?: string;
  endpoint_template: string;
  method?: string;
  headers?: Record<string, string>;
  list_path: string;
  field_map: Record<string, string>;
  countries: string[];
  niches?: string[];
  source_sample_url?: string;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
}

interface SampleLead {
  business_name: string;
  phone?: string | null;
  website?: string | null;
  email?: string | null;
  address?: string | null;
  rating?: number | null;
  reviews_count?: number | null;
}

interface CandidatePath {
  path: string;
  count: number;
  mode: string;
  fieldMap: Record<string, string>;
  availableKeys: string[];
  preview: SampleLead[];
}

interface CustomSourceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (provider: CustomProviderRecipe) => void;
  openImportOnMount?: boolean;
}

const MAPPABLE_FIELDS = [
  { key: 'business_name', label: 'Business Name', required: true },
  { key: 'phone', label: 'Phone', required: false },
  { key: 'website', label: 'Website', required: false },
  { key: 'email', label: 'Email', required: false },
  { key: 'address', label: 'Address', required: false },
  { key: 'city', label: 'City', required: false },
  { key: 'country', label: 'Country', required: false },
  { key: 'rating', label: 'Rating', required: false },
  { key: 'reviews_count', label: 'Reviews Count', required: false }
] as const;

const MODE_LABELS: Record<string, string> = {
  json: 'JSON API',
  json_ld: 'JSON-LD',
  next_data: 'Next.js Data'
};

export function CustomSourceModal({
  isOpen,
  onClose,
  onSaved,
  openImportOnMount = false
}: CustomSourceModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [sampleUrl, setSampleUrl] = useState('');
  const [sampleNiche, setSampleNiche] = useState('');
  const [sampleCity, setSampleCity] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);

  const [showImportPaste, setShowImportPaste] = useState(false);
  const [importText, setImportText] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState('json');
  const [endpointTemplate, setEndpointTemplate] = useState('');
  const [sourceSampleUrl, setSourceSampleUrl] = useState('');
  const [listPath, setListPath] = useState('$');
  const [fieldMap, setFieldMap] = useState<Record<string, string>>({});
  const [availableKeys, setAvailableKeys] = useState<string[]>([]);
  const [candidates, setCandidates] = useState<CandidatePath[]>([]);
  const [sampleLeads, setSampleLeads] = useState<SampleLead[]>([]);
  const [showMapping, setShowMapping] = useState(false);

  const [sourceName, setSourceName] = useState('');
  const [description, setDescription] = useState('');
  const [countriesInput, setCountriesInput] = useState('*');
  const [importedHeaders, setImportedHeaders] = useState<Record<string, string>>({});
  const [importedId, setImportedId] = useState<string>('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setBlockedReason(null);
    setShowImportPaste(openImportOnMount);
    setShowMapping(false);
  }, [isOpen, openImportOnMount]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const resetAll = () => {
    setStep(1);
    setSampleUrl('');
    setSampleNiche('');
    setSampleCity('');
    setBlockedReason(null);
    setShowImportPaste(false);
    setImportText('');
    setMode('json');
    setEndpointTemplate('');
    setSourceSampleUrl('');
    setListPath('$');
    setFieldMap({});
    setAvailableKeys([]);
    setCandidates([]);
    setSampleLeads([]);
    setShowMapping(false);
    setSourceName('');
    setDescription('');
    setCountriesInput('*');
    setImportedHeaders({});
    setImportedId('');
  };

  const handleClose = () => {
    resetAll();
    onClose();
  };

  const guessSourceName = (urlStr: string) => {
    try {
      const host = new URL(urlStr).hostname.replace(/^www\./i, '');
      const base = host.split('.')[0] || host;
      return base.charAt(0).toUpperCase() + base.slice(1);
    } catch {
      return '';
    }
  };

  const handleAnalyze = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const url = sampleUrl.trim();
    if (!url) {
      setBlockedReason('Paste a public directory search URL first.');
      return;
    }
    setAnalyzing(true);
    setBlockedReason(null);
    try {
      const res = await fetch('/api/search/providers/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          sampleNiche: sampleNiche.trim(),
          sampleCity: sampleCity.trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setBlockedReason(data?.blockedReason || data?.error || `Could not analyze URL (HTTP ${res.status}).`);
        return;
      }

      setMode(data.mode || 'json');
      setEndpointTemplate(data.endpointTemplate || url);
      setSourceSampleUrl(data.sourceSampleUrl || url);
      setListPath(data.listPath || '$');
      setFieldMap(data.fieldMap || {});
      setAvailableKeys(Array.isArray(data.availableKeys) ? data.availableKeys : []);
      setCandidates(Array.isArray(data.candidatePaths) ? data.candidatePaths : []);
      setSampleLeads(Array.isArray(data.sampleLeads) ? data.sampleLeads : []);
      if (!sourceName.trim()) {
        setSourceName(guessSourceName(data.sourceSampleUrl || url));
      }
      setImportedId('');
      setImportedHeaders({});
      setStep(2);
    } catch (err: any) {
      setBlockedReason(err?.message || 'Network error while analyzing URL.');
    } finally {
      setAnalyzing(false);
    }
  };

  const applyCandidate = (path: string) => {
    const found = candidates.find(c => c.path === path);
    if (!found) return;
    setListPath(found.path);
    setMode(found.mode || mode);
    setFieldMap(found.fieldMap || {});
    setAvailableKeys(Array.isArray(found.availableKeys) ? found.availableKeys : []);
    setSampleLeads(Array.isArray(found.preview) ? found.preview : []);
  };

  const applyImportedRecipe = (rawText: string) => {
    setBlockedReason(null);
    let parsed: any;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      setBlockedReason('Invalid JSON file. Expected a declarative Quarry source recipe object.');
      return;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      setBlockedReason('Recipe JSON must be a single object.');
      return;
    }
    const tpl = String(parsed.endpoint_template || parsed.endpointTemplate || '').trim();
    const fm = parsed.field_map || parsed.fieldMap;
    if (!tpl || !fm || typeof fm !== 'object' || !fm.business_name) {
      setBlockedReason('Recipe JSON must include "endpoint_template" and "field_map.business_name".');
      return;
    }
    setImportedId(String(parsed.id || '').trim());
    setSourceName(String(parsed.name || guessSourceName(tpl) || 'Imported Source').trim());
    setDescription(String(parsed.description || '').trim());
    setEndpointTemplate(tpl);
    setSourceSampleUrl(String(parsed.source_sample_url || parsed.sourceSampleUrl || '').trim());
    setListPath(String(parsed.list_path || parsed.listPath || '$').trim() || '$');
    setFieldMap(fm);
    setAvailableKeys(Object.values(fm).filter((v): v is string => typeof v === 'string' && Boolean(v)));
    setImportedHeaders(parsed.headers && typeof parsed.headers === 'object' && !Array.isArray(parsed.headers) ? parsed.headers : {});
    const countriesArr = Array.isArray(parsed.countries) ? parsed.countries : ['*'];
    setCountriesInput(countriesArr.join(', ') || '*');
    setSampleLeads([]);
    setShowImportPaste(false);
    setStep(3);
    toast.success('Recipe JSON loaded. Review details and click Save Source.');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      applyImportedRecipe(String(reader.result || ''));
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.readAsText(file);
  };

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const name = sourceName.trim();
    const tpl = endpointTemplate.trim();
    if (!name) {
      toast.error('Enter a source name.');
      return;
    }
    if (!tpl) {
      toast.error('Endpoint template URL is required.');
      return;
    }
    if (!fieldMap.business_name) {
      toast.error('Map the "Business Name" field before saving.');
      setStep(2);
      setShowMapping(true);
      return;
    }
    const countries = countriesInput
      .split(',')
      .map(c => c.trim().toUpperCase())
      .filter(Boolean);

    setSaving(true);
    try {
      const res = await fetch('/api/search/providers/custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: importedId || undefined,
          name,
          description: description.trim(),
          endpoint_template: tpl,
          method: 'GET',
          headers: importedHeaders,
          list_path: listPath || '$',
          field_map: fieldMap,
          countries: countries.length > 0 ? countries : ['*'],
          niches: ['*'],
          source_sample_url: sourceSampleUrl || undefined
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.provider) {
        throw new Error(data?.error || 'Could not save custom source.');
      }
      toast.success(`Saved "${data.provider.name}". It is now ready in Find Leads.`);
      onSaved(data.provider);
      handleClose();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save custom source.');
    } finally {
      setSaving(false);
    }
  };

  const steps = [
    { num: 1, label: 'Paste URL' },
    { num: 2, label: 'Preview' },
    { num: 3, label: 'Save' }
  ] as const;

  return (
    <div
      className="fixed inset-0 z-[1300] bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <Card className="w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden border-[var(--q-border-strong)]">
        {/* Header */}
        <div className="px-5 py-3.5 flex items-center justify-between border-b border-[var(--q-border)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg flex items-center justify-center bg-[var(--q-accent-soft)] border border-[var(--q-accent-border)] text-[var(--q-accent)] shrink-0">
              <Globe className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[var(--q-ink)] leading-tight">
                Add Custom Lead Source
              </h3>
              <p className="text-[11px] text-[var(--q-muted)] truncate">
                Declarative JSON recipe (no eval, no arbitrary code execution)
              </p>
            </div>
          </div>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={handleClose} aria-label="Close modal">
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>

        {/* Step Indicator */}
        <div className="px-5 py-2.5 flex items-center gap-2 border-b border-[var(--q-border)] bg-[var(--q-surface)]/55 shrink-0">
          {steps.map((s, idx) => {
            const done = step > s.num;
            const active = step === s.num;
            return (
              <React.Fragment key={s.num}>
                <div className="flex items-center gap-1.5 text-xs">
                  <span
                    className={cn(
                      'w-5 h-5 rounded-full flex items-center justify-center text-[10.5px] font-semibold border',
                      active
                        ? 'bg-[var(--q-accent)] border-[var(--q-accent)] text-white'
                        : done
                          ? 'bg-[var(--q-card)] border-[var(--q-ok)] text-[var(--q-ok)]'
                          : 'bg-[var(--q-card)] border-[var(--q-border)] text-[var(--q-muted)]'
                    )}
                  >
                    {done ? <Check className="w-3 h-3" /> : s.num}
                  </span>
                  <span className={cn('font-medium', active ? 'text-[var(--q-ink)]' : 'text-[var(--q-muted)]')}>
                    {s.label}
                  </span>
                </div>
                {idx < steps.length - 1 && <div className="flex-1 h-px bg-[var(--q-border)]" />}
              </React.Fragment>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {step === 1 && (
            <form id="custom-source-analyze-form" onSubmit={handleAnalyze} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[var(--q-ink)]">
                  Directory search URL
                </label>
                <Input
                  type="url"
                  autoFocus
                  value={sampleUrl}
                  onChange={(e) => setSampleUrl(e.target.value)}
                  placeholder="https://example-directory.com/search?q=plumber&city=Austin"
                  className="font-mono text-xs h-9"
                />
                <p className="text-[11px] text-[var(--q-muted)]">
                  Open a public directory, search for a trade and city, and paste the link here. Works with public JSON APIs, JSON-LD, and Next.js data pages.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-[var(--q-ink)]">
                    Keyword used in link (Optional)
                  </label>
                  <Input
                    type="text"
                    value={sampleNiche}
                    onChange={(e) => setSampleNiche(e.target.value)}
                    placeholder="e.g. plumber"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-[var(--q-ink)]">
                    City used in link (Optional)
                  </label>
                  <Input
                    type="text"
                    value={sampleCity}
                    onChange={(e) => setSampleCity(e.target.value)}
                    placeholder="e.g. Austin"
                    className="h-8 text-xs"
                  />
                </div>
              </div>

              {blockedReason && (
                <div className="rounded-lg p-3 flex items-start gap-2.5 text-xs border border-amber-500/35 bg-amber-500/10 text-[var(--q-ink)]">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-semibold">Could not capture this URL</div>
                    <div className="text-[11px] text-[var(--q-body)] leading-relaxed">{blockedReason}</div>
                  </div>
                </div>
              )}

              {/* Import Recipe JSON */}
              <div className="pt-3 border-t border-[var(--q-border)] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--q-muted)]">
                    Have a shared <code>.json</code> recipe?
                  </span>
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload className="w-3 h-3" />
                      <span>Upload JSON file</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => setShowImportPaste(p => !p)}
                    >
                      {showImportPaste ? 'Hide paste box' : 'Paste JSON'}
                    </Button>
                  </div>
                </div>

                {showImportPaste && (
                  <div className="space-y-2 rounded-lg p-3 bg-[var(--q-surface)]/70 border border-[var(--q-border)]">
                    <textarea
                      value={importText}
                      onChange={(e) => setImportText(e.target.value)}
                      rows={5}
                      placeholder='{"name":"My Directory","endpoint_template":"https://...","list_path":"results","field_map":{"business_name":"name","phone":"phone"}}'
                      className="w-full rounded-md border border-[var(--q-border)] bg-[var(--q-card)] px-2.5 py-2 text-[11px] font-mono outline-none text-[var(--q-ink)] focus:border-[var(--q-accent)]"
                    />
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="xs"
                        disabled={!importText.trim()}
                        onClick={() => applyImportedRecipe(importText)}
                      >
                        Load Recipe
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </form>
          )}

          {step === 2 && (
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant="info" className="text-[10.5px]">
                    {MODE_LABELS[mode] || mode}
                  </Badge>
                  <span className="text-xs text-[var(--q-muted)] tabular-nums">
                    Showing <strong className="text-[var(--q-ink)]">{sampleLeads.length}</strong> sample businesses
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => setShowMapping(p => !p)}
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  <span>{showMapping ? 'Hide mapping' : 'Adjust mapping'}</span>
                  <ChevronDown className={cn('w-3 h-3 transition-transform', showMapping && 'rotate-180')} />
                </Button>
              </div>

              {showMapping && (
                <div className="rounded-xl p-3.5 space-y-3 bg-[var(--q-surface)]/70 border border-[var(--q-border)]">
                  {candidates.length > 1 && (
                    <div className="space-y-1">
                      <label className="block text-[10.5px] font-semibold uppercase tracking-wide text-[var(--q-muted)]">
                        Detected JSON Array Path
                      </label>
                      <Select
                        value={listPath}
                        onValueChange={applyCandidate}
                        className="h-8 w-full bg-[var(--q-card)] font-mono text-xs"
                      >
                        {candidates.map(c => (
                          <option key={c.path} value={c.path}>
                            {c.path} ({c.count} items, {MODE_LABELS[c.mode] || c.mode})
                          </option>
                        ))}
                      </Select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {MAPPABLE_FIELDS.map(f => {
                      const currentVal = fieldMap[f.key] || '';
                      const keyChoices = Array.from(new Set([...(currentVal ? [currentVal] : []), ...availableKeys]));
                      return (
                        <div key={f.key} className="space-y-1">
                          <label className="block text-[10.5px] font-medium text-[var(--q-muted)]">
                            {f.label}{f.required ? ' *' : ''}
                          </label>
                          <Select
                            value={currentVal}
                            onValueChange={(val) => setFieldMap(prev => {
                              const next = { ...prev };
                              if (!val) delete next[f.key];
                              else next[f.key] = val;
                              return next;
                            })}
                            className="h-8 w-full bg-[var(--q-card)] font-mono text-[11px]"
                          >
                            <option value="">(None)</option>
                            {keyChoices.map(k => (
                              <option key={k} value={k}>{k}</option>
                            ))}
                          </Select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Preview Table */}
              <div className="rounded-xl border border-[var(--q-border)] overflow-x-auto bg-[var(--q-card)]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--q-surface)]/80 border-b border-[var(--q-border)] text-[10.5px] uppercase tracking-wider text-[var(--q-muted)]">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Business Name</th>
                      <th className="px-3 py-2 font-semibold">Phone</th>
                      <th className="px-3 py-2 font-semibold">Website</th>
                      <th className="px-3 py-2 font-semibold">Address</th>
                      <th className="px-3 py-2 font-semibold text-right">Rating</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--q-border)]">
                    {sampleLeads.length > 0 ? sampleLeads.map((lead, idx) => (
                      <tr key={idx} className="hover:bg-[var(--q-surface)]/40">
                        <td className="px-3 py-2 font-semibold text-[var(--q-ink)] whitespace-nowrap max-w-[180px] truncate">
                          {lead.business_name}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-[var(--q-body)] whitespace-nowrap">
                          {lead.phone || '-'}
                        </td>
                        <td className="px-3 py-2 text-[11px] text-[var(--q-muted)] max-w-[160px] truncate">
                          {lead.website || '-'}
                        </td>
                        <td className="px-3 py-2 text-[11px] text-[var(--q-muted)] max-w-[180px] truncate">
                          {lead.address || '-'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[11px] text-[var(--q-body)] whitespace-nowrap">
                          {lead.rating && lead.rating > 0 ? `${lead.rating}${lead.reviews_count ? ` (${lead.reviews_count})` : ''}` : '-'}
                        </td>
                      </tr>
                    )) : (
                      <tr>
                        <td colSpan={5} className="px-3 py-6 text-center text-[var(--q-muted)]">
                          No sample rows available.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="text-[11px] text-[var(--q-muted)] font-mono truncate">
                Path: <span className="text-[var(--q-ink)]">{listPath}</span>
              </div>
            </div>
          )}

          {step === 3 && (
            <form id="custom-source-save-form" onSubmit={handleSave} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[var(--q-ink)]">
                    Source Name *
                  </label>
                  <Input
                    type="text"
                    autoFocus
                    value={sourceName}
                    onChange={(e) => setSourceName(e.target.value)}
                    placeholder="e.g. YellowPages US"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[var(--q-ink)]">
                    Countries
                  </label>
                  <Input
                    type="text"
                    value={countriesInput}
                    onChange={(e) => setCountriesInput(e.target.value)}
                    placeholder="* (Global) or US, GB, AE"
                    className="h-9 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[var(--q-ink)]">
                  Endpoint Template URL *
                </label>
                <Input
                  type="text"
                  value={endpointTemplate}
                  onChange={(e) => setEndpointTemplate(e.target.value)}
                  placeholder="https://example.com/api/search?q={{NICHE}}&city={{CITY}}"
                  className="h-9 font-mono text-xs"
                />
                <p className="text-[11px] text-[var(--q-muted)]">
                  Use <code>{'{{NICHE}}'}</code> and <code>{'{{CITY}}'}</code> where Quarry should plug in each search keyword and city.
                </p>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[var(--q-ink)]">
                  Description (Optional)
                </label>
                <Input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short note on what this source covers"
                  className="h-8 text-xs"
                />
              </div>

              <div className="rounded-lg px-3 py-2.5 bg-[var(--q-surface)]/70 border border-[var(--q-border)] text-[11px] text-[var(--q-muted)] space-y-1">
                <div>
                  <span className="font-semibold text-[var(--q-ink)]">List path:</span>{' '}
                  <code className="font-mono">{listPath}</code>
                </div>
                <div className="truncate">
                  <span className="font-semibold text-[var(--q-ink)]">Mapped fields:</span>{' '}
                  <code className="font-mono">{Object.keys(fieldMap).join(', ') || 'none'}</code>
                </div>
              </div>
            </form>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 flex items-center justify-between gap-2 border-t border-[var(--q-border)] bg-[var(--q-canvas)]/60 shrink-0">
          <div>
            {step > 1 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setStep(prev => (prev === 3 && sampleLeads.length === 0 ? 1 : ((prev - 1) as 1 | 2)))}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={handleClose}>
              Cancel
            </Button>
            {step === 1 && (
              <Button
                type="submit"
                form="custom-source-analyze-form"
                size="sm"
                disabled={analyzing || !sampleUrl.trim()}
                className="font-semibold"
              >
                {analyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                <span>{analyzing ? 'Analyzing...' : 'Analyze URL'}</span>
              </Button>
            )}
            {step === 2 && (
              <Button
                type="button"
                size="sm"
                disabled={!fieldMap.business_name}
                onClick={() => setStep(3)}
                className="font-semibold"
              >
                <span>Continue</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            )}
            {step === 3 && (
              <Button
                type="submit"
                form="custom-source-save-form"
                size="sm"
                disabled={saving || !sourceName.trim() || !endpointTemplate.trim()}
                className="font-semibold"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>Save Source</span>
              </Button>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
