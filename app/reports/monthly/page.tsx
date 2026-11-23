"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, FileDown, RefreshCcw, Receipt } from "lucide-react";
import Header from "@/components/layout/Header";
import Sidebar from "@/components/layout/Sidebar";
import { auth } from "@/lib/firebase";

type Cafe = { id: string; name: string };
type Device = { deviceId: string; cafeId: string | null; sessions: number; revenue: number; minutes: number };
type CafeSummary = { cafeId: string; cafeName: string; sessions: number; revenue: number; noirShare: number; cafeShare: number; minutes: number };
type Daily = { date: string; sessions: number; revenue: number; minutes: number };
type Report = {
  success: boolean; error?: string; cafes?: Cafe[];
  summary: { completedSessions: number; activeSessions: number; totalRevenue: number; totalMinutes: number; noirShare: number; cafeShare: number };
  byDevice: Device[]; byCafe: CafeSummary[]; daily: Daily[]; generatedAt: string;
};
const idr = (value: number) => `Rp ${Math.round(value || 0).toLocaleString("id-ID")}`;
const duration = (value: number) => {
  const minutes = Math.max(0, Math.round(value || 0));
  return `${Math.floor(minutes / 60)} jam ${minutes % 60} menit`;
};
const dateInWib = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
const readableDate = (date: string) => new Date(`${date}T12:00:00+07:00`).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });
const thisMonthStart = () => dateInWib(new Date()).slice(0, 7) + "-01";

export default function MonthlyReportPage() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [from, setFrom] = useState(thisMonthStart);
  const [to, setTo] = useState(() => dateInWib(new Date()));
  const [cafeId, setCafeId] = useState("all");
  const [cafes, setCafes] = useState<Cafe[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  // V9: a standalone export snapshot ensures the selected partner never receives another cafe's figures.
  const [exportOpen, setExportOpen] = useState(false);
  const [exportKind, setExportKind] = useState<"partner" | "internal">("partner");
  const [exportCafeId, setExportCafeId] = useState("all");
  const [exportFrom, setExportFrom] = useState(from);
  const [exportTo, setExportTo] = useState(to);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState("");
  const [printSnapshot, setPrintSnapshot] = useState<{ kind: "partner" | "internal"; cafeId: string; from: string; to: string; report: Report; cafeName: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (from > to) throw new Error("Tanggal mulai tidak boleh melebihi tanggal akhir.");
      const user = auth.currentUser;
      if (!user) throw new Error("Silakan login kembali.");
      const token = await user.getIdToken();
      const params = new URLSearchParams({ period: "custom", from, to, cafeId });
      const response = await fetch(`/api/admin/session-analytics?${params}`, { cache: "no-store", headers: { Authorization: `Bearer ${token}` } });
      const result = (await response.json()) as Report;
      if (!response.ok || !result.success) throw new Error(result.error || "Gagal memuat laporan.");
      setReport(result);
      setCafes(result.cafes ?? []);
    } catch (err) {
      setReport(null);
      setError(err instanceof Error ? err.message : "Gagal memuat laporan.");
    } finally { setLoading(false); }
  }, [from, to, cafeId, refresh]);

  useEffect(() => { const timer = setTimeout(() => { void load(); }, 0); return () => clearTimeout(timer); }, [load]);
  const openExport = () => {
    setExportKind("partner");
    setExportCafeId(cafeId === "all" ? (cafes[0]?.id || "") : cafeId);
    setExportFrom(from);
    setExportTo(to);
    setExportError("");
    setExportOpen(true);
  };

  const exportDocument = async () => {
    setExportError("");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(exportFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(exportTo) || exportFrom > exportTo) {
      setExportError("Pilih tanggal mulai dan akhir yang valid."); return;
    }
    if (exportKind === "partner" && (!exportCafeId || exportCafeId === "all")) {
      setExportError("Laporan mitra wajib memilih satu kafe."); return;
    }
    setExportBusy(true);
    try {
      const user = auth.currentUser;
      if (!user) throw new Error("Silakan login kembali.");
      const token = await user.getIdToken();
      const requestedCafe = exportKind === "partner" ? exportCafeId : exportCafeId || "all";
      const params = new URLSearchParams({ period: "custom", from: exportFrom, to: exportTo, cafeId: requestedCafe });
      const response = await fetch(`/api/admin/session-analytics?${params}`, { cache: "no-store", headers: { Authorization: `Bearer ${token}` } });
      const result = await response.json() as Report;
      if (!response.ok || !result.success) throw new Error(result.error || "Gagal mengambil data ekspor.");
      const target = cafes.find((cafe) => cafe.id === requestedCafe);
      if (exportKind === "partner" && !target) throw new Error("Kafe yang dipilih tidak ditemukan. Muat ulang halaman.");
      // Wait for the DOM to commit the export snapshot before triggering the browser print dialog.
      setPrintSnapshot({ kind: exportKind, cafeId: requestedCafe, from: exportFrom, to: exportTo, report: result, cafeName: target?.name ?? "Seluruh Kafe" });
      setExportOpen(false);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Gagal menyiapkan laporan PDF.");
    } finally { setExportBusy(false); }
  };

  useEffect(() => {
    if (!printSnapshot) return;
    const previous = document.title;
    document.title = `NOIR - ${printSnapshot.kind === "partner" ? "Bagi Hasil Mitra" : "Laporan Internal"} - ${printSnapshot.cafeName} - ${printSnapshot.from} - ${printSnapshot.to}`;
    const onAfterPrint = () => { document.title = previous; setPrintSnapshot(null); };
    window.addEventListener("afterprint", onAfterPrint);
    const timer = window.setTimeout(() => window.print(), 300);
    return () => { window.clearTimeout(timer); window.removeEventListener("afterprint", onAfterPrint); document.title = previous; };
  }, [printSnapshot]);

  const selectedCafe = cafes.find((cafe) => cafe.id === cafeId);
  const label = selectedCafe?.name ?? (cafeId === "all" ? "Seluruh Kafe" : cafeId);
  const sum = report?.summary;
  const generated = report?.generatedAt ? new Date(report.generatedAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }) : "-";

  return <div className="min-h-screen bg-slate-50 noir-unified-v14 noir-visual-v12 noir-ui-original-v11 print:bg-white">
    <div className="print:hidden"><Sidebar collapsed={collapsed} onToggle={() => setCollapsed((prev) => !prev)} mobileOpen={mobileSidebarOpen} onMobileClose={() => setMobileSidebarOpen(false)} /></div>
    <main className={`min-h-screen transition-all duration-300 print:ml-0 ${collapsed ? "lg:ml-20" : "lg:ml-64"}`}>
      <div className="print:hidden"><Header onMenuClick={() => setMobileSidebarOpen((prev) => !prev)} /></div>
      <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 print:max-w-none print:space-y-4 print:p-0">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center print:hidden">
          <div><h1 className="text-2xl font-bold text-slate-900">Laporan Periode Kafe</h1><p className="text-sm text-slate-500">Pilih kafe dan tanggal kerja sama, lalu ekspor menjadi PDF yang rapi.</p></div>
        </div>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm print:hidden">
          <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-700"><CalendarDays size={18} /> Filter Laporan</div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <label className="text-xs font-medium text-slate-600">Kafe<select value={cafeId} onChange={(event) => setCafeId(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm"><option value="all">Semua Kafe</option>{cafes.map((cafe) => <option value={cafe.id} key={cafe.id}>{cafe.name}</option>)}</select></label>
            <label className="text-xs font-medium text-slate-600">Dari Tanggal<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm" /></label>
            <label className="text-xs font-medium text-slate-600">Sampai Tanggal<input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm" /></label>
            <div className="flex items-end gap-2"><button type="button" onClick={() => {setFrom(thisMonthStart()); setTo(dateInWib(new Date()));}} className="flex-1 rounded-lg border border-slate-300 px-3 py-2.5 text-xs font-semibold">Bulan Ini</button><button type="button" onClick={() => setRefresh((value) => value + 1)} title="Muat ulang" className="rounded-lg border border-slate-300 p-2.5"><RefreshCcw size={16} /></button></div>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4"><p className="text-xs text-slate-500">Tanggal awal dan akhir termasuk dalam laporan (WIB).</p><button type="button" disabled={loading || !!error || !report} onClick={openExport} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40"><FileDown size={16} /> Pilih &amp; Export PDF</button></div>
        </section>
        {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 print:hidden">{error}</div>}
        {loading && <div className="rounded-xl bg-white p-8 text-center text-sm text-slate-500 print:hidden">Memuat laporan...</div>}
        {!loading && report && <article className="print:hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 print:rounded-none print:border-0 print:p-0 print:shadow-none">
          <header className="mb-7 flex flex-wrap justify-between gap-4 border-b-2 border-slate-900 pb-5 print:mb-4">
            <div><div className="text-xs font-extrabold tracking-[.2em] text-slate-500">NOIR PLAYBOX</div><h2 className="mt-2 text-2xl font-bold text-slate-900">Laporan Performa Kafe</h2><p className="mt-1 text-sm text-slate-600">{label}</p></div>
            <div className="text-left text-xs text-slate-600 sm:text-right"><p className="font-bold text-slate-900">{readableDate(from)} – {readableDate(to)}</p><p className="mt-2">Dibuat: {generated} WIB</p><p>Jenis: Laporan Performa Operasional</p><p>Basis: sesi COMPLETED</p></div>
          </header>
          <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4 print:grid-cols-4">
            <Metric label="Omzet Kotor" value={idr(sum?.totalRevenue ?? 0)} />
            <Metric label="Rental Selesai" value={String(sum?.completedSessions ?? 0)} />
            <Metric label="Durasi Penggunaan" value={duration(sum?.totalMinutes ?? 0)} />
            <Metric label="Rata-rata / Sesi" value={idr((sum?.totalRevenue ?? 0) / Math.max(sum?.completedSessions ?? 0, 1))} />
          </div>
          <section className="mb-7 break-inside-avoid"><h3 className="mb-3 border-b border-slate-200 pb-2 text-base font-bold text-slate-900">Ringkasan Bagi Hasil</h3><div className="grid grid-cols-2 gap-4"><Metric label="Bagian NOIR" value={idr(sum?.noirShare ?? 0)} /><Metric label="Bagian Mitra Kafe" value={idr(sum?.cafeShare ?? 0)} /></div><p className="mt-2 text-xs text-slate-500">Berdasarkan persentase bagi hasil yang tersimpan pada konfigurasi kafe saat laporan dibuat. Bukan bukti pembayaran atau settlement final.</p></section>
          <section className="mb-7 break-inside-avoid">
            <div className="mb-3 flex items-baseline justify-between gap-2 border-b border-slate-200 pb-2"><h3 className="text-base font-bold text-slate-900">Grafik Tren Omzet</h3><span className="text-[11px] text-slate-500">Rupiah (IDR) · WIB</span></div>
            <RevenueChart daily={report.daily || []} from={from} to={to} />
            <p className="mt-2 text-xs text-slate-500">Grafik berdasarkan tanggal mulai sesi yang sudah selesai. Periode panjang dikelompokkan per minggu.</p>
          </section>
          {cafeId === "all" && <ReportTable title="Performa Per Kafe" headers={["Kafe", "Sesi", "Durasi", "Omzet", "Bagian NOIR", "Bagian Kafe"]} rows={report.byCafe.map((row) => [row.cafeName, String(row.sessions), duration(row.minutes), idr(row.revenue), idr(row.noirShare), idr(row.cafeShare)])} />}
          <ReportTable title="Performa Per PlayBox" headers={["PlayBox", "Kafe", "Sesi", "Durasi", "Omzet"]} rows={report.byDevice.map((row) => [row.deviceId, cafes.find((cafe) => cafe.id === row.cafeId)?.name ?? row.cafeId ?? "-", String(row.sessions), duration(row.minutes), idr(row.revenue)])} />
          <footer className="mt-6 flex items-start gap-2 border-t border-slate-200 pt-4 text-xs text-slate-500"><Receipt size={15} className="shrink-0" /><p>Omzet dihitung dari sesi selesai (COMPLETED) berdasarkan tanggal mulai rental dalam zona Asia/Jakarta. Sesi yang belum selesai tidak masuk omzet. Laporan ini untuk rekonsiliasi internal; cocokkan dengan transaksi pembayaran sebelum settlement.</p></footer>
        </article>}
        {printSnapshot && <PrintableSettlement key={`${printSnapshot.kind}-${printSnapshot.cafeId}-${printSnapshot.from}-${printSnapshot.to}`} snapshot={printSnapshot} />}
      </div>
    </main>
    {exportOpen && <div role="dialog" aria-modal="true" aria-labelledby="export-title" className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4 print:hidden">
      <div className="w-full max-w-xl space-y-5 rounded-2xl bg-white p-5 shadow-2xl sm:p-7">
        <div><h2 id="export-title" className="text-xl font-bold text-slate-900">Export Laporan PDF</h2><p className="mt-1 text-sm text-slate-500">Pilih dokumen yang akan dicetak pada kertas A4.</p></div>
        <fieldset className="grid gap-2 text-sm"><legend className="mb-2 font-semibold text-slate-700">Jenis dokumen</legend>
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3"><input type="radio" checked={exportKind === "partner"} onChange={() => {setExportKind("partner"); if (exportCafeId === "all") setExportCafeId(cafes[0]?.id || "");}} /> Laporan Bagi Hasil Mitra Kafe</label>
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3"><input type="radio" checked={exportKind === "internal"} onChange={() => setExportKind("internal")} /> Laporan Internal NOIR</label>
        </fieldset>
        <label className="block text-sm font-semibold text-slate-700">Kafe
          <select value={exportCafeId} onChange={(event) => setExportCafeId(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 bg-white p-3 font-normal">
            {exportKind === "internal" && <option value="all">Semua Kafe</option>}
            {cafes.map((cafe) => <option key={cafe.id} value={cafe.id}>{cafe.name}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm font-semibold text-slate-700">Dari Tanggal<input type="date" value={exportFrom} onChange={(event) => setExportFrom(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 p-2.5 font-normal" /></label>
          <label className="text-sm font-semibold text-slate-700">Sampai Tanggal<input type="date" value={exportTo} onChange={(event) => setExportTo(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 p-2.5 font-normal" /></label>
        </div>
        <p className="rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">{exportKind === "partner" ? "PDF hanya berisi data kafe terpilih, grafik omzet, rincian PlayBox, bagian NOIR/mitra, dan kolom tanda tangan. Bukan bukti pembayaran." : "PDF internal untuk evaluasi seluruh jaringan atau satu kafe, termasuk rekap keuangan dan performa."}</p>
        {exportError && <p role="alert" className="text-sm text-red-700">{exportError}</p>}
        <div className="flex justify-end gap-2"><button type="button" disabled={exportBusy} onClick={() => setExportOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">Batal</button><button type="button" disabled={exportBusy || !cafes.length} onClick={() => void exportDocument()} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">{exportBusy ? "Menyiapkan..." : "Cetak / Simpan PDF"}</button></div>
      </div>
    </div>}
    <style jsx global>{`@page { size: A4; margin: 13mm; } @media print { html,body { background: white !important; print-color-adjust: exact; -webkit-print-color-adjust: exact; } body * { visibility: hidden; } article, article * { visibility: visible; } article { position: static; width: 100%; } .break-inside-avoid { break-inside: avoid; } table { font-size: 9px; } thead { display: table-header-group; } tr { break-inside: avoid; } h3 { break-after: avoid; } }`}</style>
  </div>;
}
function PrintableSettlement({snapshot}: {snapshot: { kind: "partner" | "internal"; cafeId: string; from: string; to: string; report: Report; cafeName: string }}) {
  const {kind, cafeId, from, to, report, cafeName} = snapshot;
  const partner = kind === "partner";
  const sum = report.summary;
  const generated = new Date(report.generatedAt).toLocaleString("id-ID", {timeZone:"Asia/Jakarta"});
  return <article className="hidden bg-white text-slate-900 print:block print:text-[11px]">
    <header className="mb-5 flex items-start justify-between border-b-2 border-slate-900 pb-4">
      <div><p className="text-xs font-extrabold tracking-[.18em]">NOIR PLAYBOX</p><h1 className="mt-3 text-xl font-bold">{partner ? "LAPORAN REKAPITULASI BAGI HASIL" : "LAPORAN PERFORMA BISNIS INTERNAL"}</h1><p className="mt-1 text-sm">{cafeName}</p></div>
      <div className="text-right text-[10px] leading-relaxed"><p className="font-semibold">PERIODE LAPORAN</p><p>{readableDate(from)} – {readableDate(to)}</p><p>Dibuat: {generated} WIB</p><p>{partner ? "Dokumen rekonsiliasi mitra" : "Dokumen internal"}</p></div>
    </header>
    <section className="mb-6 break-inside-avoid"><h2 className="mb-3 border-b border-slate-300 pb-1 text-sm font-bold">01 · Ringkasan Pendapatan</h2>
      <table className="w-full border-collapse text-xs"><tbody>
        <tr className="border-b border-slate-200"><td className="py-2">Total omzet rental selesai</td><td className="py-2 text-right font-bold">{idr(sum.totalRevenue)}</td></tr>
        <tr className="border-b border-slate-200"><td className="py-2">Total sesi rental selesai</td><td className="py-2 text-right">{sum.completedSessions}</td></tr>
        <tr className="border-b border-slate-200"><td className="py-2">Total durasi rental</td><td className="py-2 text-right">{duration(sum.totalMinutes)}</td></tr>
        <tr className="border-b border-slate-200"><td className="py-2">Bagian NOIR</td><td className="py-2 text-right font-bold">{idr(sum.noirShare)}</td></tr>
        <tr className="border-b-2 border-slate-800"><td className="py-2 font-bold">Bagian Mitra Kafe</td><td className="py-2 text-right font-bold">{idr(sum.cafeShare)}</td></tr>
      </tbody></table>
    </section>
    <section className="mb-6 break-inside-avoid"><h2 className="mb-2 border-b border-slate-300 pb-1 text-sm font-bold">02 · Tren Omzet Rental</h2><RevenueChart daily={report.daily || []} from={from} to={to} /><p className="mt-1 text-[9px] text-slate-500">Nilai berdasarkan tanggal mulai sesi berstatus COMPLETED (WIB).</p></section>
    {!partner && cafeId === "all" && <ReportTable title="03 · Performa per Kafe" headers={["Kafe","Sesi","Durasi","Omzet","Bagian NOIR","Bagian Kafe"]} rows={report.byCafe.map((r) => [r.cafeName, String(r.sessions), duration(r.minutes), idr(r.revenue), idr(r.noirShare), idr(r.cafeShare)])} />}
    <ReportTable title={partner ? "03 · Rincian Per PlayBox" : "04 · Rincian Per PlayBox"} headers={["PlayBox","Sesi","Durasi","Omzet"]} rows={report.byDevice.map((r) => [r.deviceId, String(r.sessions), duration(r.minutes), idr(r.revenue)])} />
    {partner && <section className="mt-7 break-inside-avoid border-t border-slate-300 pt-4"><h2 className="mb-2 text-sm font-bold">Konfirmasi dan Serah Terima</h2>
      <p className="text-[10px] leading-relaxed text-slate-700">Dokumen ini adalah rekap perhitungan bagi hasil periode di atas. Nilai final perlu dicocokkan dengan transaksi pembayaran. Penandatanganan rekap tidak otomatis menyatakan dana telah dibayarkan.</p>
      <div className="mt-4 grid grid-cols-2 gap-8 text-[10px]"><div><p>Tanggal konfirmasi: __________________</p><p className="mt-2 font-semibold">Pihak NOIR PLAYBOX</p><div className="h-16"/><p>(________________________)</p></div><div><p>Tanggal pembayaran: _________________</p><p className="mt-2 font-semibold">Pihak Mitra Kafe</p><div className="h-16"/><p>(________________________)</p></div></div>
      <p className="mt-4 text-[9px] text-slate-600">Bukti pembayaran/transfer harus disimpan secara terpisah. Jika ada selisih atau koreksi, terbitkan rekap yang telah direkonsiliasi.</p>
    </section>}
    <footer className="mt-6 border-t border-slate-200 pt-2 text-[9px] leading-relaxed text-slate-500">Data diperoleh dari sesi rental COMPLETED berdasarkan tanggal mulai (Asia/Jakarta); sesi aktif tidak termasuk. Perhitungan bagian mengikuti konfigurasi kafe saat laporan dibuat. Bukan faktur pajak atau bukti pembayaran. {partner ? "Hanya berlaku untuk kafe yang tercantum." : "Untuk penggunaan internal NOIR."}</footer>
  </article>;
}
function Metric({label,value}:{label:string;value:string}) { return <div className="break-inside-avoid rounded-xl border border-slate-200 bg-slate-50 p-4 print:p-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-2 text-lg font-bold text-slate-900 print:text-base">{value}</p></div>; }
function ReportTable({title,headers,rows}:{title:string;headers:string[];rows:string[][]}) { return <section className="mb-7"><h3 className="mb-3 border-b border-slate-200 pb-2 text-base font-bold text-slate-900">{title}</h3><div className="overflow-x-auto print:overflow-visible"><table className="w-full border-collapse text-left text-xs"><thead><tr className="bg-slate-100">{headers.map((h) => <th key={h} className="border-b border-slate-200 px-3 py-2 font-semibold text-slate-700 print:px-1">{h}</th>)}</tr></thead><tbody>{rows.length ? rows.map((row,i) => <tr key={i} className="border-b border-slate-100">{row.map((value,j) => <td key={j} className={`px-3 py-2 text-slate-700 print:px-1 ${j===0 ? "font-semibold" : ""}`}>{value}</td>)}</tr>) : <tr><td colSpan={headers.length} className="py-5 text-center text-slate-400">Belum ada sesi selesai pada periode ini.</td></tr>}</tbody></table></div></section>; }

/** SVG native keeps sharp, legible vectors when Chrome prints to PDF. */
function RevenueChart({ daily, from, to }: { daily: Daily[]; from: string; to: string }) {
  const days = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000) + 1;
  const weekly = days > 45;
  const buckets = new Map<string, number>();
  for (const item of daily) {
    const offset = Math.round((Date.parse(`${item.date}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000);
    if (offset < 0 || offset >= days) continue;
    const bucketOffset = weekly ? Math.floor(offset / 7) * 7 : offset;
    const key = new Date(Date.parse(`${from}T12:00:00Z`) + bucketOffset * 86400000).toISOString().slice(0, 10);
    buckets.set(key, (buckets.get(key) || 0) + item.revenue);
  }
  const count = weekly ? Math.ceil(days / 7) : days;
  const entries = Array.from({ length: count }, (_, index) => {
    const key = new Date(Date.parse(`${from}T12:00:00Z`) + index * (weekly ? 7 : 1) * 86400000).toISOString().slice(0, 10);
    return { label: `${key.slice(8, 10)}/${key.slice(5, 7)}`, revenue: buckets.get(key) || 0 };
  });
  const max = Math.max(1, ...entries.map((item) => item.revenue));
  const W = 780, H = 250, left = 76, right = 14, top = 20, bottom = 42;
  const chartW = W - left - right, chartH = H - top - bottom;
  const step = chartW / Math.max(1, entries.length);
  const currencyCompact = (n: number) => n >= 1000000 ? `${(n / 1000000).toLocaleString("id-ID", { maximumFractionDigits: 1 })} jt` : n >= 1000 ? `${Math.round(n / 1000).toLocaleString("id-ID")} rb` : String(Math.round(n));
  if (!daily.length || entries.every((item) => item.revenue === 0)) {
    return <div className="flex h-44 items-center justify-center rounded-xl border border-slate-200 text-sm text-slate-500">Tidak ada omzet pada periode ini.</div>;
  }
  const showEvery = Math.max(1, Math.ceil(entries.length / 9));
  return <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-2 print:p-1">
    <svg role="img" aria-label="Grafik omzet berdasarkan periode" viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" xmlns="http://www.w3.org/2000/svg">
      {[0, .25, .5, .75, 1].map((fraction) => {
        const y = top + chartH * (1 - fraction);
        return <g key={fraction}><line x1={left} x2={W-right} y1={y} y2={y} stroke="#e2e8f0" strokeWidth="1" /><text x={left-10} y={y+4} fontSize="11" fill="#475569" textAnchor="end">{currencyCompact(max * fraction)}</text></g>;
      })}
      {entries.map((item, i) => {
        const barH = (item.revenue / max) * chartH;
        const x = left + i * step + step * .13;
        return <g key={i}><rect x={x} y={top+chartH-barH} width={Math.max(1, step*.74)} height={barH} rx="2" fill="#334155" />{i % showEvery === 0 && <text x={left+i*step+step/2} y={H-16} fontSize="11" fill="#475569" textAnchor="middle">{item.label}</text>}</g>;
      })}
      <text x={left} y={12} fontSize="10" fill="#64748b">{weekly ? "Per minggu (tanggal awal)" : "Per hari"}</text>
    </svg>
  </div>;
}
