'use client';

import React, { useEffect, useState } from 'react';
import { LayoutTemplate, ArrowRight, FolderLock } from 'lucide-react';

interface TemplatesScreenProps {
  onUseTemplate: () => void;
}

export function TemplatesScreen({ onUseTemplate }: TemplatesScreenProps) {
  const [templates, setTemplates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/templates')
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (Array.isArray(data?.templates)) setTemplates(data.templates);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="py-12 text-center text-xs" style={{ color: 'var(--q-muted)' }}>
        Loading local templates...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {templates.length > 0 ? templates.map((tpl: any, idx: number) => (
          <div key={tpl.id || idx} className="q-card rounded-[10px] p-5 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <span
                  className="text-[11px] font-medium px-2.5 py-0.5 rounded-full capitalize"
                  style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }}
                >
                  {tpl.niche || 'General'} · Active
                </span>
                <span className="text-[11px] font-mono flex items-center gap-1" style={{ color: 'var(--q-muted)' }}>
                  <FolderLock className="w-3 h-3" /> gitignored
                </span>
              </div>
              <h3 className="text-[15px] font-semibold" style={{ color: 'var(--q-ink)' }}>
                {tpl.name || tpl.id}
              </h3>
              <p className="text-xs mt-1.5 leading-relaxed" style={{ color: 'var(--q-muted)' }}>
                Automatically hydrates each lead&apos;s real business name, rating, Google reviews, phone, address, and hours via Notion dynamic preview.
              </p>
            </div>

            <div className="pt-3 flex items-center justify-between gap-2" style={{ borderTop: '1px solid var(--q-border)' }}>
              <span className="text-[11px] font-mono truncate" style={{ color: 'var(--q-muted)' }}>
                /templates/{tpl.niche || 'niche'}
              </span>
              <button
                type="button"
                onClick={onUseTemplate}
                className="q-cta h-8 px-3 rounded-[7px] text-xs font-semibold flex items-center gap-1.5 shrink-0"
              >
                <span>Use in Outreach</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )) : (
          <div className="q-card rounded-[10px] p-8 col-span-full text-center space-y-2">
            <LayoutTemplate className="w-6 h-6 mx-auto" style={{ color: 'var(--q-muted)' }} />
            <div className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>No local templates found</div>
            <p className="text-xs" style={{ color: 'var(--q-muted)' }}>
              Place any HTML website template folder inside <code>/templates/&lt;niche&gt;/</code> and Quarry will auto-discover it.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
