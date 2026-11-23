"use client";

import CafeOverviewCharts from "@/components/dashboard/CafeOverviewCharts"; // NOIR_ADMIN_CAFE_CHARTS_V20

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { onAuthStateChanged } from "firebase/auth";
import { Activity, ArrowUpRight, Building2, CircleDollarSign, Gamepad2, RefreshCw, ShieldAlert, WifiOff } from "lucide-react";
import Sidebar from "@/components/layout/Sidebar";
import Header from "@/components/layout/Header";
import { auth } from "@/lib/firebase";
import { useDashboardPreferences } from "@/hooks/useDashboardPreferences";
import { useSmartPolling } from "@/hooks/useSmartPolling";

type Cafe = { id: string; name: string; active: boolean };
type RegistryDevice = { deviceId: string; cafeId: string | null; active: boolean };
type LiveDevice = { id: string; status: "ON" | "OFF" | "OFFLINE"; online: boolean; session: { status: string; totalPrice: number } | null };
type Session = { id: string; cafeId: string | null; status: "ACTIVE" | "COMPLETED"; totalPrice: number };
type Alert = { cafeId: string; riskLevel?: string };
type Alerts = { preparing: Alert[]; shutdown: Alert[]; endedWithoutBilling: Alert[] };
type OverviewData = { cafes: Cafe[]; registry: RegistryDevice[]; devices: LiveDevice[]; sessions: Session[]; alerts: Alerts | null; admin: boolean; role: string; updatedAt: Date };
type CafeSummary = { id: string; name: string; active: boolean; units: number; on: number; off: number; offline: number; rentals: number; revenue: number; completed: number; preparing: number; warnings: number; shutdown: number; noBilling: number };

const money = (amount: number) => `Rp${Math.round(amount).toLocaleString("id-ID")}`;
const emptyAlerts: Alerts = { preparing: [], shutdown: [], endedWithoutBilling: [] };

export default function Home() {
  const preferences = useDashboardPreferences();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [data, setData] = useState<OverviewData | null>(null);
  const [selectedCafe, setSelectedCafe] = useState("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);

  useEffect(() => onAuthStateChanged(auth, () => setAuthReady(true)), []);

  const load = useCallback(async (manual = false) => {
    if (!auth.currentUser) { setLoading(false); return; }
    if (inFlight.current) { await inFlight.current; return; }
    if (manual) setRefreshing(true);
    const request = (async () => {
      try {
        const token = await auth.currentUser!.getIdToken();
        const headers = { Authorization: `Bearer ${token}` };
        const get = async (path: string) => {
          const response = await fetch(path, { headers, cache: "no-store" });
          const json = await response.json();
          if (!response.ok || json.success === false) throw new Error(json.error || `Gagal memuat ${path}`);
          return json;
        };
        const [live, profile] = await Promise.all([get("/api/realtime/overview"), get("/api/auth/profile")]);
        const admin = profile.profile?.role === "admin";
        // NOIR_OVERVIEW_CAFE_SIMPLIFY_V21: Gunakan role profil untuk bagian Overview khusus admin pusat.
        // Endpoint admin tidak dipanggil untuk operator; hak akses tetap diproses di server.
        // NOIR_OPERATOR_REVENUE_V18: API membatasi pendapatan ke cafeId akun.
        const [cafes, sessions, alerts] = await Promise.all([
          get("/api/admin/cafes"),
          get("/api/admin/session-analytics?period=daily"),
          admin ? get("/api/admin/alerts") : Promise.resolve(null),
        ]);
        const registry = (live.registryDevices ?? []) as RegistryDevice[];
        const cafeRows: Cafe[] = cafes.cafes ?? [];
        setData({
          cafes: cafeRows,
          registry,
          devices: live.devices ?? [],
          sessions: sessions?.sessions ?? [],
          alerts: alerts ? { preparing: alerts.preparing ?? [], shutdown: alerts.shutdown ?? [], endedWithoutBilling: alerts.endedWithoutBilling ?? [] } : null,
          admin,
          role: String(profile.profile?.role ?? ""),
          updatedAt: new Date(),
        });
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Gagal memuat overview");
      } finally { setLoading(false); setRefreshing(false); }
    })();
    inFlight.current = request;
    try { await request; } finally { if (inFlight.current === request) inFlight.current = null; }
  }, []);

  useEffect(() => { if (!authReady) return; const timer = setTimeout(() => { void load(); }, 0); return () => clearTimeout(timer); }, [authReady, load]);
  useSmartPolling(() => load(), { enabled: authReady && Boolean(auth.currentUser) && preferences.autoRefresh, intervalMs: Math.max(30, preferences.refreshInterval) * 1000 });

  const summaries = useMemo(() => {
    if (!data) return [];
    const live = new Map(data.devices.map((device) => [device.id.toUpperCase(), device]));
    const cafes = new Map<string, CafeSummary>();
    const ensure = (id: string) => {
      if (!cafes.has(id)) {
        const cafe = data.cafes.find((row) => row.id === id);
        cafes.set(id, { id, name: cafe?.name ?? (id === "unassigned" ? "Belum ditetapkan ke kafe" : id), active: cafe?.active ?? true, units: 0, on: 0, off: 0, offline: 0, rentals: 0, revenue: 0, completed: 0, preparing: 0, warnings: 0, shutdown: 0, noBilling: 0 });
      }
      return cafes.get(id)!;
    };
    data.cafes.forEach((cafe) => ensure(cafe.id));
    data.registry.forEach((entry) => {
      const row = ensure(entry.cafeId || "unassigned");
      row.units += 1;
      const device = live.get(entry.deviceId.toUpperCase());
      if (!device || device.status === "OFFLINE") row.offline += 1;
      else if (device.status === "ON") row.on += 1;
      else row.off += 1;
      if (device?.session?.status === "ACTIVE") row.rentals += 1;
    });
    data.sessions.forEach((session) => {
      if (session.status !== "COMPLETED") return;
      const row = ensure(session.cafeId || "unassigned");
      row.completed += 1;
      row.revenue += Math.max(0, Number(session.totalPrice) || 0);
    });
    const alerts = data.alerts ?? emptyAlerts;
    alerts.preparing.forEach((alert) => { const row = ensure(alert.cafeId || "unassigned"); row.preparing++; if (alert.riskLevel === "WARNING" || alert.riskLevel === "SUSPICIOUS") row.warnings++; });
    alerts.shutdown.forEach((alert) => { ensure(alert.cafeId || "unassigned").shutdown++; });
    alerts.endedWithoutBilling.forEach((alert) => { ensure(alert.cafeId || "unassigned").noBilling++; });
    return [...cafes.values()].sort((a, b) => a.name.localeCompare(b.name, "id"));
  }, [data]);
  const shown = selectedCafe === "all" ? summaries : summaries.filter((cafe) => cafe.id === selectedCafe);
  const total = shown.reduce((a, c) => ({ units: a.units + c.units, on: a.on + c.on, off: a.off + c.off, offline: a.offline + c.offline, rentals: a.rentals + c.rentals, revenue: a.revenue + c.revenue, completed: a.completed + c.completed, preparing: a.preparing + c.preparing, warnings: a.warnings + c.warnings, shutdown: a.shutdown + c.shutdown, noBilling: a.noBilling + c.noBilling }), { units: 0, on: 0, off: 0, offline: 0, rentals: 0, revenue: 0, completed: 0, preparing: 0, warnings: 0, shutdown: 0, noBilling: 0 });
  const maxRevenue = Math.max(1, ...shown.map((cafe) => cafe.revenue));

  return <div className="min-h-screen bg-slate-50 noir-unified-v14 noir-visual-v12 noir-ui-original-v11">
    <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((value) => !value)} mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />
    <main className={`min-h-screen transition-all duration-300 ${collapsed ? "lg:ml-20" : "lg:ml-64"}`}>
      <Header onMenuClick={() => setMobileOpen((value) => !value)} />
      <div className="mx-auto max-w-[1600px] space-y-6 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div><p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-600">NOIR PLAYBOX · BUSINESS COMMAND CENTER</p><h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">Overview Bisnis</h1><p className="mt-1 text-sm text-slate-500">Pantau performa seluruh kafe, pendapatan, rental, dan kondisi PlayBox dari satu halaman.</p></div>
          <div className="flex items-center gap-2"><span className="hidden text-xs text-slate-500 sm:inline">{data ? `Update ${data.updatedAt.toLocaleTimeString("id-ID")}` : "Belum tersinkron"}</span><button onClick={() => void load(true)} disabled={refreshing} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><RefreshCw size={16} className={refreshing ? "animate-spin" : ""} /> Refresh</button></div>
        </div>
        {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">Tidak dapat memperbarui data: {error}. {data ? "Data terakhir masih ditampilkan." : "Periksa login dan koneksi."}</div>}
        {loading && !data ? <div className="rounded-2xl border bg-white p-10 text-center text-sm text-slate-500">Memuat data bisnis...</div> : <>
          {/* NOIR_ADMINCAFE_SCOPE_V23: Satu kafe, tanpa dropdown lintas cabang. */}
          {data?.role === "admin_cafe" ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700"><span className="flex items-center gap-2"><Building2 size={18} /> Kafe Anda</span><span>{summaries[0]?.name ?? "Kafe akun ini"}</span></div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2 text-sm font-semibold text-slate-700"><Building2 size={18} /> Cakupan laporan</div><select aria-label="Filter kafe" className="min-w-[220px] rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-800" value={selectedCafe} onChange={(event) => setSelectedCafe(event.target.value)}><option value="all">Semua kafe</option>{summaries.map((cafe) => <option value={cafe.id} key={cafe.id}>{cafe.name}</option>)}</select></div>
          )}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-6">
            <Metric title="Kafe terdaftar" value={String(shown.length)} detail={`${shown.filter((cafe) => cafe.active).length} aktif`} icon={<Building2 size={19} />} />
            <Metric title="Total PlayBox" value={String(total.units)} detail={`${total.on} ON · ${total.off} OFF`} icon={<Gamepad2 size={19} />} />
            <Metric title="Rental berjalan" value={String(total.rentals)} detail="Sesi aktif saat ini" icon={<Activity size={19} />} />
            <Metric title="Pendapatan hari ini" value={money(total.revenue)} detail="Sesi selesai, berdasarkan waktu mulai" icon={<CircleDollarSign size={19} />} />
            <Metric title="Unit offline" value={String(total.offline)} detail="Perlu pengecekan koneksi" icon={<WifiOff size={19} />} warning={total.offline > 0} />
            <Metric title="Perlu perhatian" value={data?.admin ? String(total.warnings + total.shutdown) : "—"} detail="Preparing berisiko + shutdown" icon={<ShieldAlert size={19} />} warning={total.warnings + total.shutdown > 0} />
          </div>
          <CafeOverviewCharts />
          {/* NOIR_ADMIN_CAFE_OVERVIEW_V22: section bisnis pusat tidak tampil untuk admin kafe */}
          {data?.role !== "admin_cafe" && (
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(280px,1fr)]">
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5"><div><h2 className="font-bold text-slate-900">Performa per kafe</h2><p className="mt-1 text-xs text-slate-500">Ringkasan operasional dan omzet setiap lokasi</p></div><Link href="/cafes" className="inline-flex items-center gap-1 text-sm font-semibold text-blue-600">Kelola kafe <ArrowUpRight size={15} /></Link></div>
              <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Kafe</th><th className="px-4 py-3 text-center">Unit</th><th className="px-4 py-3 text-center">Rental</th><th className="px-4 py-3 text-center">Offline</th><th className="px-4 py-3 text-right">Omzet hari ini</th><th className="px-5 py-3 text-right">Atensi</th></tr></thead><tbody className="divide-y divide-slate-100">{shown.map((cafe) => <tr key={cafe.id} className="hover:bg-slate-50"><td className="px-5 py-4"><p className="font-semibold text-slate-900">{cafe.name}</p><p className="text-xs text-slate-500">{cafe.active ? "Aktif" : "Nonaktif"} · {cafe.on} ON / {cafe.off} OFF</p></td><td className="px-4 py-4 text-center">{cafe.units}</td><td className="px-4 py-4 text-center font-semibold">{cafe.rentals}</td><td className="px-4 py-4 text-center">{cafe.offline ? <span className="font-semibold text-amber-600">{cafe.offline}</span> : 0}</td><td className="px-4 py-4 text-right font-semibold">{money(cafe.revenue)}</td><td className="px-5 py-4 text-right">{data?.admin ? cafe.warnings + cafe.shutdown : "—"}</td></tr>)}{shown.length === 0 && <tr><td colSpan={6} className="px-5 py-8 text-center text-slate-500">Belum ada data kafe. Tambahkan kafe dan hubungkan perangkat.</td></tr>}</tbody></table></div>
            </section>
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-bold text-slate-900">Kesehatan operasional</h2><p className="mt-1 text-xs text-slate-500">Indikator langsung untuk lokasi terpilih</p><div className="mt-5 space-y-4"><StatusLine label="PlayBox ON" value={total.on} max={total.units} color="bg-emerald-500" /><StatusLine label="PlayBox OFF" value={total.off} max={total.units} color="bg-slate-400" /><StatusLine label="Offline" value={total.offline} max={total.units} color="bg-amber-500" /></div><div className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-100 pt-5"><SmallMetric title="Sesi selesai hari ini" value={String(total.completed)} /><SmallMetric title="Preparing aktif" value={data?.admin ? String(total.preparing) : "—"} /><SmallMetric title="Shutdown aktif" value={data?.admin ? String(total.shutdown) : "—"} /><SmallMetric title="Unbilled (30 log)" value={data?.admin ? String(total.noBilling) : "—"} /></div><Link href="/admin" className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-blue-600">Lihat monitoring risiko <ArrowUpRight size={15} /></Link></section>
          </div>
          )}
          {data && data.role !== "admin_cafe" && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold text-slate-900">Kontribusi omzet hari ini</h2><p className="mt-1 text-xs text-slate-500">Omzet dari sesi COMPLETED yang dimulai hari ini; bukan laporan settlement kas</p></div><Link href="/analytics/daily" className="text-sm font-semibold text-blue-600">Analytics harian <ArrowUpRight size={15} className="inline" /></Link></div><div className="mt-5 space-y-4">{shown.filter((cafe) => cafe.revenue > 0).sort((a,b) => b.revenue - a.revenue).map((cafe) => <div key={cafe.id}><div className="mb-1.5 flex justify-between gap-3 text-sm"><span className="font-medium text-slate-700">{cafe.name}</span><span className="font-bold text-slate-900">{money(cafe.revenue)}</span></div><div className="h-2.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600" style={{ width: `${(cafe.revenue / maxRevenue) * 100}%` }} /></div></div>)}{shown.every((cafe) => cafe.revenue <= 0) && <p className="text-sm text-slate-500">Belum ada sesi selesai dengan waktu mulai hari ini.</p>}</div></section>}
          {data?.role !== "admin_cafe" && <div className="grid gap-4 sm:grid-cols-3"><QuickLink href="/realtime" title="Live PlayBox" description="Kontrol dan pantau setiap unit" /><QuickLink href="/analytics/7-days" title="Tren 7 hari" description="Analisis pertumbuhan pemakaian" /><QuickLink href="/reports/monthly" title="Laporan bulanan" description="Tinjau hasil bisnis lintas kafe" /></div>}
          {data?.role !== "admin_cafe" && <p className="text-xs text-slate-500">Catatan: status unit berasal dari Tuya, sesi dari Firebase. Unit tanpa cafeId masuk kategori “Belum ditetapkan ke kafe”. Angka unbilled mengikuti maksimal 30 log yang disediakan endpoint alert, bukan total historis.</p>}
        </>}
      </div>
    </main>
  </div>;
}

function Metric({ title, value, detail, icon, warning = false }: { title: string; value: string; detail: string; icon: React.ReactNode; warning?: boolean }) { return <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center justify-between gap-2 text-slate-500"><span className="text-xs font-semibold">{title}</span><span className={warning ? "text-amber-600" : "text-blue-600"}>{icon}</span></div><div className="mt-3 break-words text-2xl font-bold tracking-tight text-slate-900">{value}</div><p className="mt-1 text-[11px] leading-4 text-slate-500">{detail}</p></div>; }
function SmallMetric({ title, value }: { title: string; value: string }) { return <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">{title}</p><p className="mt-1 text-xl font-bold text-slate-900">{value}</p></div>; }
function StatusLine({ label, value, max, color }: { label: string; value: number; max: number; color: string }) { return <div><div className="mb-1.5 flex justify-between text-sm"><span className="text-slate-600">{label}</span><span className="font-semibold text-slate-900">{value} / {max}</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${color}`} style={{ width: `${max ? (value / max) * 100 : 0}%` }} /></div></div>; }
function QuickLink({ href, title, description }: { href: string; title: string; description: string }) { return <Link href={href} className="group flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:border-blue-300"><div><h3 className="font-bold text-slate-900">{title}</h3><p className="mt-1 text-xs text-slate-500">{description}</p></div><ArrowUpRight className="text-blue-600 transition group-hover:translate-x-0.5" size={20} /></Link>; }
