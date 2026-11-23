"use client";

import { ChevronLeft, ChevronRight, History, RefreshCw, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import Header from "@/components/layout/Header";
import Sidebar from "@/components/layout/Sidebar";
import { auth } from "@/lib/firebase";
import { useAuth } from "@/components/providers/AuthProvider"; // NOIR_ADMINCAFE_SCOPE_V23

type SessionRow = {
  id: string;
  deviceId: string;
  cafeId: string | null;
  status: "ACTIVE" | "COMPLETED";
  startedAt: string | null;
  endedAt: string | null;
  totalMinutes: number;
  totalPrice: number;
};
type CafeOption = { id: string; name: string };
type ResponseData = {
  success: boolean;
  error?: string;
  sessions?: SessionRow[];
  cafes?: CafeOption[];
  cafeFilter?: string;
};

const PAGE_SIZE = 20;

export default function HistoryPage() {
  const { profile } = useAuth();
  const isCafeAdmin = profile?.role === "admin_cafe";
  const ownCafeId = isCafeAdmin ? profile?.cafeId : null;
  const [collapsed, setCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [cafes, setCafes] = useState<CafeOption[]>([]);
  const [cafeId, setCafeId] = useState("all");
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (requestedCafe: string) => {
    setLoading(true);
    try {
      const user = auth.currentUser;
      if (!user) throw new Error("User belum login");
      const token = await user.getIdToken();
      const params = new URLSearchParams({ period: "history", cafeId: requestedCafe });
      const response = await fetch(`/api/admin/session-analytics?${params}`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await response.json()) as ResponseData;
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Gagal mengambil sesi");
      }
      setSessions(data.sessions ?? []);
      setCafes(data.cafes ?? []);
      if (data.cafeFilter && data.cafeFilter !== requestedCafe) {
        setCafeId(data.cafeFilter);
      }
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal mengambil sesi";
      setError(message.includes("FAILED_PRECONDITION") || message.includes("requires an index")
        ? "Riwayat belum dapat dimuat karena indeks Firestore masih diperlukan. Admin pusat perlu mengaktifkan indeks sessions (cafeId, startedAt) di Firebase Console."
        : message);
      setSessions([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { void load(cafeId); }, 0);
    return () => clearTimeout(timer);
  }, [cafeId, load]);

  const cafeNames = useMemo(() => new Map(cafes.map((cafe) => [cafe.id, cafe.name])), [cafes]);
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return sessions.filter((session) => {
      if (status !== "all" && session.status !== status) return false;
      if (!needle) return true;
      return [session.deviceId, session.id, session.cafeId ?? "", cafeNames.get(session.cafeId ?? "") ?? ""]
        .some((value) => value.toLowerCase().includes(needle));
    });
  }, [sessions, status, search, cafeNames]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visible = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const activeCount = sessions.filter((session) => session.status === "ACTIVE").length;
  const completedCount = sessions.filter((session) => session.status === "COMPLETED").length;
  const completedRevenue = sessions.filter((session) => session.status === "COMPLETED")
    .reduce((sum, session) => sum + session.totalPrice, 0);
  const cafeName = (id: string | null) => id ? cafeNames.get(id) ?? id : "Belum ditetapkan";

  return (
    <div className="min-h-screen bg-slate-50 noir-unified-v14 noir-visual-v12 noir-ui-original-v11">
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((prev) => !prev)}
        mobileOpen={mobileSidebarOpen} onMobileClose={() => setMobileSidebarOpen(false)} />
      <main className={`min-h-screen transition-all duration-300 ${collapsed ? "lg:ml-20" : "lg:ml-64"}`}>
        <Header onMenuClick={() => setMobileSidebarOpen((prev) => !prev)} />
        <div className="space-y-5 p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-slate-900">Riwayat Sessions</h1>
              <p className="mt-1 text-sm text-slate-500">Pantau rental berdasarkan kafe dan PlayBox tanpa mencampur seluruh cabang.</p>
            </div>
            <button onClick={() => void load(cafeId)} disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              <RefreshCw size={15} className={loading ? "animate-spin" : ""} /> Refresh
            </button>
          </div>

          {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}

          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { title: "Sesi pada hasil", value: String(sessions.length), note: "Maks. 150 sesi terbaru" },
              { title: "Sedang aktif", value: String(activeCount), note: "Pada hasil yang dimuat" },
              { title: "Selesai", value: String(completedCount), note: `Billing selesai: ${rupiah(completedRevenue)}` },
            ].map((item) => (
              <div key={item.title} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{item.title}</div>
                <div className="mt-1 text-2xl font-bold text-slate-900">{loading ? "…" : item.value}</div>
                <div className="mt-1 text-xs text-slate-500">{item.note}</div>
              </div>
            ))}
          </div>

          <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-[minmax(180px,1fr)_minmax(150px,0.65fr)_minmax(220px,1.4fr)]">
            {isCafeAdmin ? (
              <div className="space-y-1 text-xs font-semibold text-slate-600">
                <span>Kafe</span>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800">{cafes.find((cafe) => cafe.id === ownCafeId)?.name ?? ownCafeId ?? "Memuat kafe..."}</div>
              </div>
            ) : (
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              <span>Kafe</span>
              <select value={cafeId} onChange={(event) => { setCafeId(event.target.value); setPage(1); }}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800">
                <option value="all">Semua Kafe</option>
                {cafes.map((cafe) => <option key={cafe.id} value={cafe.id}>{cafe.name}</option>)}
              </select>
            </label>
            )}
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              <span>Status</span>
              <select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800">
                <option value="all">Semua Status</option><option value="ACTIVE">Aktif</option><option value="COMPLETED">Selesai</option>
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              <span>Cari PlayBox / ID sesi</span>
              <span className="relative block">
                <Search size={16} className="absolute left-3 top-3 text-slate-400" />
                <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }}
                  placeholder="Contoh: PS01" className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-800" />
              </span>
            </label>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <h2 className="font-semibold text-slate-900">Daftar Sesi</h2>
              <span className="text-xs text-slate-500">{loading ? "Memuat..." : `${filtered.length} sesi pada hasil yang dimuat`}</span>
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="min-w-full divide-y divide-slate-100">
                <thead className="bg-slate-50"><tr>
                  {["PlayBox / Sesi", "Kafe", "Mulai", "Selesai", "Durasi", "Billing", "Status"].map((label) =>
                    <th key={label} className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {!loading && visible.map((session) => (
                    <tr key={session.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3"><div className="font-semibold text-slate-900">{session.deviceId}</div><div className="max-w-[150px] truncate text-xs text-slate-400" title={session.id}>{session.id}</div></td>
                      <td className="px-4 py-3 text-sm text-slate-600">{cafeName(session.cafeId)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-sm text-slate-600">{dateTime(session.startedAt)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-sm text-slate-600">{dateTime(session.endedAt)}</td>
                      <td className="px-4 py-3 text-sm text-slate-600">{duration(session.totalMinutes)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-sm font-semibold text-slate-800">{rupiah(session.totalPrice)}</td>
                      <td className="px-4 py-3"><StatusBadge status={session.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="divide-y divide-slate-100 md:hidden">
              {!loading && visible.map((session) => (
                <div key={session.id} className="space-y-2 p-4">
                  <div className="flex items-center justify-between gap-2"><div className="font-semibold text-slate-900">{session.deviceId} <span className="text-xs font-normal text-slate-500">· {cafeName(session.cafeId)}</span></div><StatusBadge status={session.status} /></div>
                  <div className="text-xs text-slate-500">{dateTime(session.startedAt)} – {dateTime(session.endedAt)}</div>
                  <div className="flex justify-between text-sm"><span>{duration(session.totalMinutes)}</span><strong>{rupiah(session.totalPrice)}</strong></div>
                </div>
              ))}
            </div>
            {(loading || !visible.length) && <div className="px-4 py-10 text-center text-sm text-slate-500">{loading ? "Memuat riwayat..." : "Tidak ada sesi yang sesuai filter."}</div>}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3">
              <span className="text-xs text-slate-500">Halaman {safePage} dari {totalPages} · 20 sesi per halaman</span>
              <div className="flex gap-2">
                <button onClick={() => setPage(Math.max(1, safePage - 1))} disabled={safePage === 1 || loading} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-40" aria-label="Halaman sebelumnya"><ChevronLeft size={16} /></button>
                <button onClick={() => setPage(Math.min(totalPages, safePage + 1))} disabled={safePage >= totalPages || loading} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-40" aria-label="Halaman berikutnya"><ChevronRight size={16} /></button>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500"><History size={14} /> Maksimal 150 sesi terbaru per kafe/filter. Ini bukan total histori sepanjang waktu; halaman berikutnya membagi hasil yang sudah dimuat.</div>
        </div>
      </main>
    </div>
  );
}

function StatusBadge({ status }: { status: SessionRow["status"] }) {
  return <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${status === "ACTIVE" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{status === "ACTIVE" ? "Aktif" : "Selesai"}</span>;
}
function rupiah(value: number) { return `Rp${(Number(value) || 0).toLocaleString("id-ID")}`; }
function dateTime(value: string | null) { return value ? new Date(value).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "short", timeStyle: "short" }) : "-"; }
function duration(minutes: number) {
  const safe = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(safe / 60);
  const remaining = safe % 60;
  return !hours ? `${remaining}m` : !remaining ? `${hours}j` : `${hours}j ${remaining}m`;
}
