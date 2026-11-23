"use client";

import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { auth } from "@/lib/firebase";
import { useAuth } from "@/components/providers/AuthProvider";

type Point = { date: string; revenue: number; sessions: number; minutes: number };
type Device = { deviceId: string; revenue: number; sessions: number };
type PeriodData = {
  success: boolean;
  error?: string;
  summary: { totalRevenue: number; completedSessions: number; totalMinutes: number };
  daily: Point[];
  byDevice: Device[];
};
const rupiah = (n: number) => `Rp${Math.round(n || 0).toLocaleString("id-ID")}`;
const card = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";

export default function CafeOverviewCharts() {
  const { profile } = useAuth();
  const [week, setWeek] = useState<PeriodData | null>(null);
  const [month, setMonth] = useState<PeriodData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const cafeId = profile?.cafeId;
  useEffect(() => {
    if (profile?.role !== "admin_cafe") return;
    if (!cafeId) return;
    let active = true;
    const load = async () => {
      setLoading(true); setError("");
      try {
        const user = auth.currentUser;
        if (!user) throw new Error("Silakan login kembali.");
        const token = await user.getIdToken();
        const get = async (period: string): Promise<PeriodData> => {
          const response = await fetch(`/api/admin/session-analytics?period=${period}`, {
            headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
          });
          const body = (await response.json()) as PeriodData;
          if (!response.ok || !body.success) throw new Error(body.error || "Gagal memuat analitik kafe");
          return body;
        };
        const [w, m] = await Promise.all([get("7-days"), get("30-days")]);
        if (active) { setWeek(w); setMonth(m); }
      } catch (e) { if (active) setError(e instanceof Error ? e.message : "Gagal memuat grafik"); }
      finally { if (active) setLoading(false); }
    };
    const timer = setTimeout(() => { if (active) void load(); }, 0);
    return () => { active = false; clearTimeout(timer); };
  }, [profile?.role, cafeId]);
  if (profile?.role !== "admin_cafe") return null;
  if (!cafeId) return <section className={`${card} text-sm text-red-700`}>Akun Admin Kafe belum memiliki cafeId.</section>;
  if (loading) return <section className={card}>Memuat grafik performa kafe...</section>;
  if (error) return <section className={`${card} text-sm text-red-700`}>Grafik kafe tidak tersedia: {error}</section>;
  if (!week || !month) return null;
  const devices = [...(month.byDevice ?? [])].sort((a,b) => b.revenue - a.revenue).slice(0, 8);
  const days7 = week.daily ?? [];
  const days30 = month.daily ?? [];
  return (
    <section className="space-y-4" aria-label="Grafik performa kafe">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Analisis Performa Kafe</h2>
        <p className="mt-1 text-sm text-slate-500">Grafik khusus kafe akun ini, berdasarkan sesi rental yang tercatat.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { title: "Omzet 7 hari", value: rupiah(week.summary.totalRevenue) },
          { title: "Omzet 30 hari", value: rupiah(month.summary.totalRevenue) },
          { title: "Rental selesai 30 hari", value: String(month.summary.completedSessions) },
          { title: "Jam penggunaan 30 hari", value: `${Math.round(month.summary.totalMinutes / 60)} jam` },
        ].map((item) => <div key={item.title} className={card}><p className="text-xs font-medium text-slate-500">{item.title}</p><p className="mt-3 text-xl font-bold text-slate-900">{item.value}</p></div>)}
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <div className={card}>
          <h3 className="font-bold text-slate-900">Tren omzet 7 hari</h3>
          <p className="mt-1 text-xs text-slate-500">Omzet sesi selesai per tanggal mulai rental (WIB)</p>
          <div className="mt-4 h-64"><ResponsiveContainer width="100%" height="100%"><LineChart data={days7}><CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" /><XAxis dataKey="date" tick={{fontSize:10}} tickFormatter={(v:string)=>v.slice(5)} /><YAxis tick={{fontSize:10}} width={50} tickFormatter={(v:number)=>`${Math.round(v/1000)}k`} /><Tooltip formatter={(v)=>rupiah(Number(v))} /><Line dataKey="revenue" stroke="#2563eb" strokeWidth={3} dot={false} name="Omzet" /></LineChart></ResponsiveContainer></div>
        </div>
        <div className={card}>
          <h3 className="font-bold text-slate-900">Sesi rental 30 hari</h3>
          <p className="mt-1 text-xs text-slate-500">Jumlah sesi selesai per hari</p>
          <div className="mt-4 h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={days30}><CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" /><XAxis dataKey="date" tick={{fontSize:10}} tickFormatter={(v:string)=>v.slice(5)} interval="preserveStartEnd" /><YAxis allowDecimals={false} tick={{fontSize:10}} width={28} /><Tooltip /><Bar dataKey="sessions" fill="#2563eb" radius={[3,3,0,0]} name="Sesi" /></BarChart></ResponsiveContainer></div>
        </div>
        <div className={`${card} xl:col-span-2`}>
          <h3 className="font-bold text-slate-900">Kontribusi omzet per PlayBox (30 hari)</h3>
          <p className="mt-1 text-xs text-slate-500">Perbandingan maksimal 8 unit dengan omzet tertinggi</p>
          {devices.length ? <div className="mt-4 h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={devices} layout="vertical" margin={{left:8,right:20}}><CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" /><XAxis type="number" tick={{fontSize:10}} tickFormatter={(v:number)=>`${Math.round(v/1000)}k`} /><YAxis type="category" dataKey="deviceId" width={76} tick={{fontSize:11}} /><Tooltip formatter={(v)=>rupiah(Number(v))} /><Bar dataKey="revenue" fill="#2563eb" radius={[0,4,4,0]} name="Omzet" /></BarChart></ResponsiveContainer></div> : <p className="mt-4 text-sm text-slate-500">Belum ada transaksi selesai pada periode ini.</p>}
        </div>
      </div>
      {/* NOIR_ADMIN_CAFE_OVERVIEW_V22: catatan teknis disembunyikan dari tampilan grafik. */}
    </section>
  );
}
