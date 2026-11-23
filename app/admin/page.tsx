"use client";

import { Activity, AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Clock3, Power, RefreshCw, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import Header from "@/components/layout/Header";
import Sidebar from "@/components/layout/Sidebar";
import { auth } from "@/lib/firebase";
import { getCafeDisplayName } from "@/lib/cafes";
import { useDashboardPreferences } from "@/hooks/useDashboardPreferences";
import { useSmartPolling } from "@/hooks/useSmartPolling";

type RiskLevel = "NORMAL" | "WARNING" | "SUSPICIOUS";
type PreparingAlert = { id: string; deviceId: string; cafeId: string; operatorUid: string | null; operatorEmail: string | null; startedAt: string | null; elapsedMinutes: number; riskLevel: RiskLevel };
type ShutdownAlert = { id: string; deviceId: string; cafeId: string; sourceSessionId: string | null; startedAt: string | null; elapsedMinutes: number };
type EndedWithoutBilling = { id: string; deviceId: string; cafeId: string; durationMinutes: number; riskLevel: RiskLevel; operatorUid: string | null; createdAt: string | null };
type AlertResponse = { success: boolean; error?: string; generatedAt: string; summary: { preparingTotal: number; preparingWarning: number; preparingSuspicious: number; shutdownActive: number; endedWithoutBilling: number }; preparing: PreparingAlert[]; shutdown: ShutdownAlert[]; endedWithoutBilling: EndedWithoutBilling[] };

const formatDateTime = (value: string | null) => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }) : "-";
const levelLabel = (level: RiskLevel) => level === "SUSPICIOUS" ? "Perlu diperiksa" : level === "WARNING" ? "Perhatian" : "Normal";
const levelStyle = (level: RiskLevel) => level === "SUSPICIOUS" ? "bg-rose-50 text-rose-700" : level === "WARNING" ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700";
function Tag({ level }: { level: RiskLevel }) { return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${levelStyle(level)}`}>{levelLabel(level)}</span>; }
function Card({ label, value, description, tone = "slate", icon }: { label: string; value: number | string; description: string; tone?: "slate" | "rose" | "amber" | "violet"; icon: React.ReactNode }) {
  const color = tone === "rose" ? "text-rose-600 bg-rose-50" : tone === "amber" ? "text-amber-600 bg-amber-50" : tone === "violet" ? "text-violet-600 bg-violet-50" : "text-slate-600 bg-slate-100";
  return <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</p><p className="mt-2 text-3xl font-bold text-slate-900">{value}</p></div><div className={`rounded-xl p-2.5 ${color}`}>{icon}</div></div><p className="mt-3 text-xs leading-relaxed text-slate-500">{description}</p></div>;
}

export default function AdminPage() {
  const preferences = useDashboardPreferences();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [data, setData] = useState<AlertResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cafeId, setCafeId] = useState("all");
  const [showHistory, setShowHistory] = useState(false);
  const [historyRiskOnly, setHistoryRiskOnly] = useState(true);

  const fetchAlerts = useCallback(async () => {
    setRefreshing(true);
    try {
      const user = auth.currentUser;
      if (!user) throw new Error("User belum login");
      const idToken = await user.getIdToken();
      const response = await fetch("/api/admin/alerts", { cache: "no-store", headers: { Authorization: `Bearer ${idToken}` } });
      const result = (await response.json()) as AlertResponse;
      if (!response.ok || !result.success) throw new Error(result.error || "Gagal mengambil data pengawasan");
      setData(result);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Gagal mengambil data pengawasan");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { const timeout = setTimeout(() => { void fetchAlerts(); }, 0); return () => clearTimeout(timeout); }, [fetchAlerts]);
  useSmartPolling(() => fetchAlerts(), { enabled: preferences.autoRefresh, intervalMs: Math.max(preferences.refreshInterval, 30) * 1000 });

  const cafes = useMemo(() => {
    if (!data) return [] as string[];
    return Array.from(new Set([...data.preparing, ...data.shutdown, ...data.endedWithoutBilling].map(item => item.cafeId).filter(id => id && id !== "-"))).sort((a, b) => getCafeDisplayName(a).localeCompare(getCafeDisplayName(b)));
  }, [data]);
  const filtered = useMemo(() => {
    const matches = (id: string) => cafeId === "all" || id === cafeId;
    return { preparing: (data?.preparing ?? []).filter(item => matches(item.cafeId)), shutdown: (data?.shutdown ?? []).filter(item => matches(item.cafeId)), history: (data?.endedWithoutBilling ?? []).filter(item => matches(item.cafeId)) };
  }, [data, cafeId]);
  const flaggedPreparing = filtered.preparing.filter(item => item.riskLevel !== "NORMAL");
  const flaggedHistory = filtered.history.filter(item => item.riskLevel !== "NORMAL");
  const suspicious = flaggedPreparing.filter(item => item.riskLevel === "SUSPICIOUS").length;
  const warning = flaggedPreparing.filter(item => item.riskLevel === "WARNING").length;
  const displayedHistory = historyRiskOnly ? flaggedHistory : filtered.history;
  const activeAttention = flaggedPreparing.length + filtered.shutdown.length;

  return <div className="min-h-screen bg-slate-50 noir-unified-v14 noir-visual-v12 noir-ui-original-v11">
    <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(prev => !prev)} mobileOpen={mobileSidebarOpen} onMobileClose={() => setMobileSidebarOpen(false)} />
    <main className={`min-h-screen transition-all duration-300 ${collapsed ? "lg:ml-20" : "lg:ml-64"}`}>
      <Header onMenuClick={() => setMobileSidebarOpen(prev => !prev)} />
      <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div><p className="text-xs font-bold uppercase tracking-[0.2em] text-slate-500">Noir Playbox / Pengawasan</p><h1 className="mt-1 text-2xl font-bold text-slate-900 sm:text-3xl">Pusat Pengawasan Operasional</h1><p className="mt-2 max-w-2xl text-sm text-slate-500">Fokus pada kejadian yang butuh perhatian. Riwayat normal disimpan di bagian audit, bukan ditampilkan sebagai alarm.</p></div>
          <div className="flex flex-wrap items-center gap-2"><label className="sr-only" htmlFor="admin-cafe-filter">Pilih kafe</label><select id="admin-cafe-filter" value={cafeId} onChange={event => setCafeId(event.target.value)} className="min-w-44 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800"><option value="all">Semua Kafe</option>{cafes.map(id => <option key={id} value={id}>{getCafeDisplayName(id)}</option>)}</select><button type="button" onClick={() => void fetchAlerts()} disabled={refreshing} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"><RefreshCw size={16} className={refreshing ? "animate-spin" : ""} /> Perbarui</button></div>
        </div>

        {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}{data && <span className="block text-xs">Data terakhir yang berhasil dimuat masih ditampilkan.</span>}</div>}
        {loading && !data && <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Memuat monitoring...</div>}
        {!loading && !data && !error && <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Belum ada data pengawasan.</div>}
        {data && <>
          <div className={`flex items-start gap-3 rounded-2xl border p-4 ${activeAttention ? "border-amber-200 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}>
            {activeAttention ? <AlertTriangle className="mt-0.5 shrink-0" size={20} /> : <CheckCircle2 className="mt-0.5 shrink-0" size={20} />}
            <div><p className="font-semibold">{activeAttention ? `${activeAttention} kejadian aktif perlu dipantau` : "Tidak ada peringatan aktif pada kafe terpilih"}</p><p className="mt-1 text-sm opacity-80">{activeAttention ? "Periksa daftar di bawah untuk meninjau unit dan durasi kejadian." : "Catatan audit sebelumnya tetap bisa diperiksa melalui Riwayat Audit."}</p></div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card icon={<ShieldAlert size={19} />} label="Perlu diperiksa" value={suspicious} description="Preparing 60 menit atau lebih" tone="rose" />
            <Card icon={<AlertTriangle size={19} />} label="Perhatian" value={warning} description="Preparing 45–59 menit" tone="amber" />
            <Card icon={<Power size={19} />} label="Shutdown aktif" value={filtered.shutdown.length} description="Status shutdown operasional; bukan otomatis indikasi pelanggaran" tone="violet" />
            <Card icon={<Activity size={19} />} label="Audit berisiko" value={flaggedHistory.length} description="Catatan berisiko di antara maksimal 30 log audit yang dikembalikan API" />
          </div>
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 px-5 py-4"><h2 className="text-lg font-bold text-slate-900">Peringatan Preparing Aktif</h2><p className="mt-1 text-sm text-slate-500">Preparing yang melebihi batas waktu; status normal tidak dimasukkan ke daftar peringatan.</p></div>
            {flaggedPreparing.length === 0 ? <p className="p-6 text-sm text-slate-500">Tidak ada Preparing yang melewati 45 menit.</p> : <div className="divide-y divide-slate-100">{flaggedPreparing.map(item => <div key={item.id} className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"><div><div className="flex flex-wrap items-center gap-2"><p className="font-bold text-slate-900">{item.deviceId}</p><Tag level={item.riskLevel} /></div><p className="mt-2 text-sm text-slate-600">{getCafeDisplayName(item.cafeId)} · Mulai {formatDateTime(item.startedAt)}</p>{item.operatorEmail && <p className="mt-1 text-xs text-slate-500">Operator: {item.operatorEmail}</p>}</div><span className="text-lg font-bold text-slate-900">{item.elapsedMinutes} menit</span></div>)}</div>}
          </section>
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 px-5 py-4"><h2 className="text-lg font-bold text-slate-900">Shutdown Sedang Berlangsung</h2><p className="mt-1 text-sm text-slate-500">Informasi status proses shutdown; cek lebih lanjut hanya jika tidak sesuai operasional.</p></div>
            {filtered.shutdown.length === 0 ? <p className="p-6 text-sm text-slate-500">Tidak ada proses shutdown aktif.</p> : <div className="divide-y divide-slate-100">{filtered.shutdown.map(item => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-5"><div><p className="font-bold text-slate-900">{item.deviceId}</p><p className="mt-1 text-sm text-slate-500">{getCafeDisplayName(item.cafeId)} · Mulai {formatDateTime(item.startedAt)}</p></div><p className="text-sm font-semibold text-violet-700">{item.elapsedMinutes} menit</p></div>)}</div>}
          </section>
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><button type="button" onClick={() => setShowHistory(prev => !prev)} aria-expanded={showHistory} className="flex w-full items-center justify-between gap-3 px-5 py-5 text-left hover:bg-slate-50"><div><h2 className="text-lg font-bold text-slate-900">Riwayat Audit</h2><p className="mt-1 text-sm text-slate-500">{filtered.history.length} catatan terbaru tersedia · {flaggedHistory.length} berisiko · {filtered.history.length - flaggedHistory.length} normal. Catatan normal bukan otomatis penyimpangan.</p></div>{showHistory ? <ChevronUp className="shrink-0 text-slate-500" /> : <ChevronDown className="shrink-0 text-slate-500" />}</button>
            {showHistory && <><div className="flex flex-wrap items-center justify-between gap-3 border-y border-slate-100 bg-slate-50 px-5 py-3"><span className="text-xs text-slate-500">API hanya mengambil maksimal 30 catatan terbaru; bukan seluruh riwayat.</span><label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={historyRiskOnly} onChange={event => setHistoryRiskOnly(event.target.checked)} className="accent-slate-900" /> Hanya tampilkan berisiko</label></div>{displayedHistory.length === 0 ? <p className="p-6 text-sm text-slate-500">Tidak ada catatan untuk filter ini.</p> : <div className="divide-y divide-slate-100">{displayedHistory.map(item => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"><div><div className="flex items-center gap-2"><p className="font-semibold text-slate-900">{item.deviceId}</p><Tag level={item.riskLevel} /></div><p className="mt-1 text-sm text-slate-500">{getCafeDisplayName(item.cafeId)} · {formatDateTime(item.createdAt)}</p></div><p className="text-sm font-semibold text-slate-700">{item.durationMinutes} menit</p></div>)}</div>}</>}
          </section>
          <p className="flex items-center gap-2 text-xs text-slate-500"><Clock3 size={14} /> Diperbarui {formatDateTime(data.generatedAt)} · Filter kafe hanya berlaku untuk tampilan Admin Pusat ini. Pembatasan akses akun kafe harus diterapkan di API.</p>
        </>}
      </div>
    </main>
  </div>;
}
