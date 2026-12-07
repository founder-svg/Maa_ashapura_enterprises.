import React, { useState, useEffect } from 'react';
import {
  X,
  Database,
  GitBranch,
  Server,
  Cloud,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  RefreshCw,
  UploadCloud,
  DownloadCloud,
  ShieldCheck,
  Trash2,
  KeyRound
} from 'lucide-react';
import {
  getGitHubDbConfig,
  saveGitHubDbConfig,
  clearGitHubToken,
  getShareableGitHubSyncLink,
  githubDbService
} from '../services/githubDbService';
import {
  getSupabaseConfig,
  saveSupabaseConfig,
  clearSupabaseConfig,
  supabaseRestService
} from '../services/supabaseClient';
import {
  apiClient,
  getBackendMode,
  setBackendMode,
  getExpressApiUrl,
  setExpressApiUrl,
  getExpressApiToken,
  setExpressApiToken
} from '../services/apiClient';
import { BackendMode } from '../types';

interface CloudBackendModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPullFromCloud: () => Promise<{ ok: boolean; source: string; updatedCount: number }>;
  onPushToCloud: () => Promise<{ ok: boolean; synced: number; errors: string[] }>;
  lastSyncedAt?: string;
}

export const CloudBackendModal: React.FC<CloudBackendModalProps> = ({
  isOpen,
  onClose,
  onPullFromCloud,
  onPushToCloud,
  lastSyncedAt
}) => {
  const [activeTab, setActiveTab] = useState<'github' | 'express' | 'supabase'>('github');
  const [mode, setMode] = useState<BackendMode>(() => getBackendMode());

  // GitHub state
  const [ghOwner, setGhOwner] = useState('');
  const [ghRepo, setGhRepo] = useState('');
  const [ghBranch, setGhBranch] = useState('main');
  const [ghToken, setGhToken] = useState('');

  // Express state
  const [expressUrl, setExpressUrlState] = useState('');
  const [expressEmail, setExpressEmail] = useState('');
  const [expressPin, setExpressPin] = useState('');
  const [expressTokenSaved, setExpressTokenSaved] = useState(false);

  // Supabase state
  const [sbUrl, setSbUrl] = useState('');
  const [sbKey, setSbKey] = useState('');

  // Status feedback
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const gh = getGitHubDbConfig();
      setGhOwner(gh.owner);
      setGhRepo(gh.repo);
      setGhBranch(gh.branch);
      setGhToken(gh.token);

      setExpressUrlState(getExpressApiUrl());
      setExpressTokenSaved(Boolean(getExpressApiToken()));
      setExpressPin('');

      const sb = getSupabaseConfig();
      setSbUrl(sb.url);
      setSbKey(sb.anonKey);

      setMode(getBackendMode());
      setStatusMsg('');
      setErrorMsg('');
      setCopiedLink(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSaveAndTestGitHub = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      saveGitHubDbConfig({
        owner: ghOwner.trim(),
        repo: ghRepo.trim(),
        branch: ghBranch.trim() || 'main',
        token: ghToken.trim(),
        autoSync: true
      });
      setBackendMode('github');
      setMode('github');
      const res = await githubDbService.testConnection();
      if (res.ok) {
        setStatusMsg(res.message);
      } else {
        setErrorMsg(res.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePull = async () => {
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await onPullFromCloud();
      if (res.ok) {
        setStatusMsg(`Pulled ${res.updatedCount} live collections from ${res.source.toUpperCase()}!`);
      } else {
        setErrorMsg('Could not pull remote data. Check repository URL or connection.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePush = async () => {
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await onPushToCloud();
      if (res.ok) {
        setStatusMsg(`Successfully committed ${res.synced} collections to Cloud Backend!`);
      } else {
        setErrorMsg(res.errors[0] || 'Push requires a valid GitHub Token, Express Server, or Supabase connection.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleTestExpress = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      setExpressApiUrl(expressUrl);
      setBackendMode('express');
      setMode('express');
      const res = await apiClient.checkExpressHealth();
      if (res.ok) setStatusMsg(res.message);
      else setErrorMsg(res.message);
    } finally {
      setBusy(false);
    }
  };

  const handleExpressLogin = async () => {
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const base = expressUrl.trim().replace(/\/$/, '');
      const res = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: expressEmail.trim(), pin: expressPin.trim() })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.token) {
        setErrorMsg(data?.message || `Express login failed (HTTP ${res.status}). Check the staff email + PIN for this server.`);
        return;
      }
      setExpressApiToken(data.token);
      setExpressTokenSaved(true);
      setExpressPin('');
      setStatusMsg(`Logged in to Express API as ${data.user?.email || expressEmail.trim()} — sync token saved on this device.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Network error contacting the Express API login endpoint.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSupabase = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      saveSupabaseConfig(sbUrl, sbKey);
      setBackendMode('supabase');
      setMode('supabase');
      const res = await supabaseRestService.testConnection();
      if (res.ok) setStatusMsg(res.message);
      else setErrorMsg(res.message);
    } finally {
      setBusy(false);
    }
  };

  const handleCopySyncLink = () => {
    const url = getShareableGitHubSyncLink();
    if (!url) return;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 3000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#04102E] via-[#061A48] to-[#0B2259] text-white px-5 py-4 flex items-center justify-between border-b border-amber-400/30">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm sm:text-base tracking-tight">
                Cloud Backend &amp; GitHub Database Center
              </h3>
              <p className="text-[11px] text-slate-400">
                Active Driver: <span className="text-emerald-400 font-bold uppercase">{mode}</span>
                {lastSyncedAt && ` • Last Sync: ${new Date(lastSyncedAt).toLocaleTimeString()}`}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Provider Tabs */}
        <div className="bg-slate-100 px-5 pt-3 flex gap-2 border-b border-slate-200 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('github')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-t-xl font-bold border-t border-x transition-all cursor-pointer ${
              activeTab === 'github'
                ? 'bg-white text-blue-900 border-slate-200 -mb-px'
                : 'bg-transparent text-slate-600 border-transparent hover:text-slate-900'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5 text-orange-600" />
            <span>GitHub Repo DB (Phase 1)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('express')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-t-xl font-bold border-t border-x transition-all cursor-pointer ${
              activeTab === 'express'
                ? 'bg-white text-blue-900 border-slate-200 -mb-px'
                : 'bg-transparent text-slate-600 border-transparent hover:text-slate-900'
            }`}
          >
            <Server className="w-3.5 h-3.5 text-blue-600" />
            <span>Node Express API</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('supabase')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-t-xl font-bold border-t border-x transition-all cursor-pointer ${
              activeTab === 'supabase'
                ? 'bg-white text-blue-900 border-slate-200 -mb-px'
                : 'bg-transparent text-slate-600 border-transparent hover:text-slate-900'
            }`}
          >
            <Cloud className="w-3.5 h-3.5 text-emerald-600" />
            <span>Supabase + Netlify (Phase 2)</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2 font-medium">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
          {statusMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-start gap-2 font-medium">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{statusMsg}</span>
            </div>
          )}

          {/* TAB 1: GITHUB REPO DB */}
          {activeTab === 'github' && (
            <div className="space-y-4">
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-blue-900 space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-blue-700" />
                  <span>GitHub as Zero-Cost Database &amp; Invoice PDF Vault</span>
                </p>
                <p className="text-[11px] text-blue-800">
                  Stores JSON collections in <code className="bg-blue-100 px-1 rounded">database/data/*.json</code> and archives every generated GST Invoice PDF inside <code className="bg-blue-100 px-1 rounded">archive/invoices/</code>. Reading works publicly; add a GitHub Token below for live multi-device writes!
                </p>
              </div>

              <form onSubmit={handleSaveAndTestGitHub} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">GitHub Owner:</label>
                    <input
                      type="text"
                      required
                      value={ghOwner}
                      onChange={e => setGhOwner(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-slate-900 outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Database Repo:</label>
                    <input
                      type="text"
                      required
                      value={ghRepo}
                      onChange={e => setGhRepo(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-slate-900 outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Branch:</label>
                    <input
                      type="text"
                      required
                      value={ghBranch}
                      onChange={e => setGhBranch(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-slate-900 outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1 flex items-center justify-between">
                    <span className="flex items-center gap-1">
                      <KeyRound className="w-3.5 h-3.5 text-slate-500" />
                      <span>GitHub Personal Access Token (Optional for Read, Required for Live Commits)</span>
                    </span>
                  </label>
                  <input
                    type="password"
                    value={ghToken}
                    onChange={e => setGhToken(e.target.value)}
                    placeholder="github_pat_... or ghp_... (stored safely in your browser)"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={busy}
                      className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white font-bold rounded-xl shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                      <span>Save &amp; Test GitHub DB</span>
                    </button>

                    {ghToken && (
                      <button
                        type="button"
                        onClick={() => {
                          clearGitHubToken();
                          setGhToken('');
                          setStatusMsg('Removed GitHub write token (switched to Read-Only / Local mode).');
                        }}
                        className="px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold rounded-xl flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Clear Token</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleCopySyncLink}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl flex items-center gap-1.5 border border-slate-300 cursor-pointer"
                    title="Copy device setup link (repo only — the GitHub token is never embedded; paste it on the new device)"
                  >
                    {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedLink ? 'Sync Link Copied!' : 'Copy Multi-Device Link'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  This link contains only the repository name — never your token. On the new phone/PC, open this Cloud Backend modal and paste the GitHub token once.
                </p>
              </form>
            </div>
          )}

          {/* TAB 2: EXPRESS API */}
          {activeTab === 'express' && (
            <div className="space-y-4">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 space-y-1">
                <p className="font-bold text-slate-900">Express.js Backend API (<code className="font-mono">server/src/index.js</code>)</p>
                <p className="text-[11px]">
                  Run <code className="bg-slate-200 px-1 rounded">cd server &amp;&amp; npm install &amp;&amp; npm start</code> locally or deploy free on <strong>Render.com</strong> using <code className="bg-slate-200 px-1 rounded">cloud/deployment/render.yaml</code>.
                </p>
              </div>
              <form onSubmit={handleTestExpress} className="space-y-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Backend API Base URL:</label>
                  <input
                    type="url"
                    required
                    value={expressUrl}
                    onChange={e => setExpressUrlState(e.target.value)}
                    placeholder="http://localhost:5000"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
                >
                  <Server className="w-3.5 h-3.5" />
                  <span>Activate &amp; Test Express API</span>
                </button>
              </form>
              <div className="p-3 bg-white border border-slate-200 rounded-xl space-y-2">
                <p className="font-bold text-slate-900 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                  Express API Login (required for sync)
                  {expressTokenSaved && <span className="text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded">TOKEN SAVED</span>}
                </p>
                <p className="text-[11px] text-slate-500">
                  The Express server now requires a login token (staff email + PIN configured on the server). Without it, sync correctly fails with HTTP 401.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="email"
                    value={expressEmail}
                    onChange={e => setExpressEmail(e.target.value)}
                    placeholder="Staff email"
                    className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-slate-900 outline-none focus:border-blue-500"
                  />
                  <input
                    type="password"
                    value={expressPin}
                    onChange={e => setExpressPin(e.target.value)}
                    placeholder="Staff PIN"
                    className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-slate-900 outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    disabled={busy || !expressEmail.trim() || !expressPin.trim()}
                    onClick={handleExpressLogin}
                    className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Login &amp; Save Token</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: SUPABASE + NETLIFY PHASE 2 */}
          {activeTab === 'supabase' && (
            <div className="space-y-4">
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 space-y-1">
                <p className="font-bold">Phase 2 Ready: Supabase PostgreSQL + Netlify SPA</p>
                <p className="text-[11px]">
                  Run <code className="bg-emerald-100 px-1 rounded">database/supabase_ready_setup.sql</code> inside your Supabase SQL Editor, then paste your Project URL and Anon Key below whenever you are ready to switch!
                </p>
              </div>
              <form onSubmit={handleSaveSupabase} className="space-y-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Supabase Project URL:</label>
                  <input
                    type="url"
                    required
                    value={sbUrl}
                    onChange={e => setSbUrl(e.target.value)}
                    placeholder="https://xyzcompany.supabase.co"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-slate-900 outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Supabase Anon Public Key:</label>
                  <input
                    type="text"
                    required
                    value={sbKey}
                    onChange={e => setSbKey(e.target.value)}
                    placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-slate-900 outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
                  >
                    <Cloud className="w-3.5 h-3.5" />
                    <span>Connect Supabase DB</span>
                  </button>
                  {sbUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        clearSupabaseConfig();
                        setSbUrl('');
                        setSbKey('');
                        setBackendMode('github');
                        setMode('github');
                        setStatusMsg('Disconnected Supabase and reverted to GitHub DB.');
                      }}
                      className="px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold rounded-xl cursor-pointer"
                    >
                      Disconnect
                    </button>
                  )}
                </div>
              </form>
            </div>
          )}

          {/* Global Manual Sync Actions */}
          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handlePull}
                className="px-3.5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
              >
                <DownloadCloud className="w-4 h-4" />
                <span>Pull Latest from Cloud</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={handlePush}
                className="px-3.5 py-2 bg-orange-600 hover:bg-orange-700 text-white font-bold rounded-xl flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <UploadCloud className="w-4 h-4" />
                <span>Push Full Snapshot to Cloud</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 text-slate-700 font-bold rounded-xl hover:bg-slate-50 cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
