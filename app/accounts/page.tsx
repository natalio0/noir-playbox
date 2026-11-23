"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Users, Plus, RefreshCw } from "lucide-react";
import Header from "@/components/layout/Header";
import Sidebar from "@/components/layout/Sidebar";
import { authenticatedFetch } from "@/lib/api-client";
import { useAuth } from "@/components/providers/AuthProvider";

type Account = { uid: string; name: string; email: string; role: string; cafeId: string | null; active: boolean; platformAccess: string };
type Cafe = { id: string; name: string };
const roleLabels: Record<string,string> = { admin: "Admin Pusat", admin_cafe: "Admin Kafe", operational: "Operator" };
const defaultForm = { name: "", email: "", password: "", role: "operational", cafeId: "", platformAccess: "android" };

export default function AccountsPage() {
  const { profile } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [cafes, setCafes] = useState<Cafe[]>([]);
  const [scope, setScope] = useState("");
  const [filter, setFilter] = useState("");
  const [cafeFilter, setCafeFilter] = useState("all");
  const [form, setForm] = useState(defaultForm);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await authenticatedFetch("/api/admin/accounts", { cache: "no-store" });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.error || "Gagal memuat akun");
      setAccounts(json.accounts || []); setCafes(json.cafes || []); setScope(json.scope || "");
    } catch (err) { setError(err instanceof Error ? err.message : "Gagal memuat akun"); }
  }, []);
  useEffect(() => { if (!profile) return; const timer = setTimeout(() => { void load(); }, 0); return () => clearTimeout(timer); }, [load, profile]);
  const visible = useMemo(() => accounts.filter(a =>
    (cafeFilter === "all" || a.cafeId === cafeFilter) &&
    `${a.name} ${a.email} ${a.role}`.toLowerCase().includes(filter.toLowerCase())
  ), [accounts, filter, cafeFilter]);
  const permitted = profile?.role === "admin" || profile?.role === "admin_cafe";
  const setRole = (role: string) => setForm(p => ({...p, role, platformAccess: role === "operational" ? "android" : "web", cafeId: role === "admin" ? "" : p.cafeId }));
  async function createAccount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const response = await authenticatedFetch("/api/admin/accounts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({...form, cafeId: scope === "admin_cafe" ? cafes[0]?.id || "" : form.cafeId}) });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.error || "Gagal membuat akun");
      setForm(defaultForm); setCreating(false); setMessage("Akun berhasil dibuat. Berikan kredensial melalui saluran aman dan minta pengguna mengganti password.");
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Gagal membuat akun"); }
    finally { setBusy(false); }
  }
  async function updateAccount(account: Account, updates: Partial<Account>) {
    if (!confirm(`Simpan perubahan akun ${account.email}?`)) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await authenticatedFetch("/api/admin/accounts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...account, ...updates }) });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.error || "Gagal mengubah akun");
      setMessage("Perubahan akun tersimpan."); await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Gagal mengubah akun"); }
    finally { setBusy(false); }
  }
  return <div className="min-h-screen bg-slate-50 noir-unified-v14 noir-visual-v12 noir-ui-original-v11">
    <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(v => !v)} mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />
    <div className={collapsed ? "lg:pl-20" : "lg:pl-64"}>
      <Header onMenuClick={() => setMobileOpen(true)} />
      <main className="mx-auto max-w-7xl space-y-6 p-4 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="noir-page-eyebrow">System / Security</p><h1 className="mt-1 flex items-center gap-2 text-2xl font-bold text-slate-900"><Users className="h-6 w-6" /> Account Management</h1><p className="mt-1 text-sm text-slate-500">Kelola akun web & Android berdasarkan role dan kafe.</p></div><div className="flex gap-2"><button onClick={() => void load()} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"><RefreshCw className="inline h-4 w-4" /> Refresh</button>{permitted && <button onClick={() => setCreating(v => !v)} className="rounded-lg noir-v12-primary px-4 py-2 text-sm"><Plus className="inline h-4 w-4" /> Tambah Akun</button>}</div></div>
        {error && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}{message && <div role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</div>}
        {!permitted && <div className="rounded-xl bg-white p-6">Akses hanya untuk Admin Pusat dan Admin Kafe.</div>}
        {permitted && <>
          <section className="grid gap-3 sm:grid-cols-3">{[{label:"Total Akun",value:accounts.length},{label:"Aktif",value:accounts.filter(a => a.active).length},{label:"Nonaktif",value:accounts.filter(a => !a.active).length}].map(card => <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">{card.label}</p><p className="mt-2 text-2xl font-bold">{card.value}</p></div>)}</section>
          {creating && <form onSubmit={createAccount} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">Buat Akun Baru</h2><div className="grid gap-3 md:grid-cols-2"><label className="text-sm">Nama<input required minLength={2} maxLength={100} className="mt-1 w-full rounded-lg border p-2" value={form.name} onChange={e=>setForm(p=>({...p,name:e.target.value}))}/></label><label className="text-sm">Email<input required type="email" className="mt-1 w-full rounded-lg border p-2" value={form.email} onChange={e=>setForm(p=>({...p,email:e.target.value}))}/></label><label className="text-sm">Password awal (min. 12 karakter)<input required type="password" autoComplete="new-password" minLength={12} className="mt-1 w-full rounded-lg border p-2" value={form.password} onChange={e=>setForm(p=>({...p,password:e.target.value}))}/></label><label className="text-sm">Role<select className="mt-1 w-full rounded-lg border p-2" value={form.role} onChange={e=>setRole(e.target.value)}>{scope === "admin" && <><option value="admin">Admin Pusat</option><option value="admin_cafe">Admin Kafe</option></>}<option value="operational">Operator</option></select></label><label className="text-sm">Kafe<select className="mt-1 w-full rounded-lg border p-2" disabled={form.role === "admin"} required={form.role !== "admin"} value={scope === "admin_cafe" ? cafes[0]?.id || "" : form.cafeId} onChange={e=>setForm(p=>({...p,cafeId:e.target.value}))}><option value="">Pilih kafe</option>{cafes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label className="text-sm">Akses platform<select className="mt-1 w-full rounded-lg border p-2" disabled={form.role !== "operational"} value={form.role !== "operational" ? "web" : form.platformAccess} onChange={e=>setForm(p=>({...p,platformAccess:e.target.value}))}><option value="android">Android</option><option value="web">Web</option><option value="both">Web & Android</option></select></label></div><p className="text-xs text-slate-500">Akun Admin hanya web; aplikasi Android saat ini khusus Operator. Password tidak disimpan di Firestore.</p><div className="flex gap-2"><button disabled={busy} className="rounded-lg noir-v12-primary px-4 py-2 text-sm">{busy ? "Menyimpan..." : "Buat Akun"}</button><button type="button" onClick={()=>setCreating(false)} className="rounded-lg noir-v12-secondary px-4 py-2 text-sm">Batal</button></div></form>}
          <section className="rounded-xl border border-slate-200 bg-white p-4"><div className="mb-4 flex flex-wrap gap-3"><input placeholder="Cari nama, email, role..." className="min-w-48 flex-1 rounded-lg border p-2 text-sm" value={filter} onChange={e=>setFilter(e.target.value)}/>{scope === "admin" && <select value={cafeFilter} onChange={e=>setCafeFilter(e.target.value)} className="rounded-lg border p-2 text-sm"><option value="all">Semua Kafe</option>{cafes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>}</div><div className="overflow-x-auto"><table className="w-full min-w-[800px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{["Nama / Email","Role","Kafe","Platform","Status","Aksi"].map(x=><th key={x} className="p-3">{x}</th>)}</tr></thead><tbody>{visible.map(a=><tr key={a.uid} className="border-t"><td className="p-3"><p className="font-semibold">{a.name}</p><p className="text-xs text-slate-500">{a.email}</p></td><td className="p-3">{roleLabels[a.role] || a.role}</td><td className="p-3">{cafes.find(c=>c.id===a.cafeId)?.name || a.cafeId || "Semua Kafe"}</td><td className="p-3 capitalize">{a.platformAccess}</td><td className="p-3"><span className={a.active ? "text-emerald-700" : "text-red-600"}>{a.active ? "Aktif" : "Nonaktif"}</span></td><td className="p-3">{a.role !== "admin" && a.uid !== profile?.uid && <button disabled={busy} onClick={()=>void updateAccount(a,{active:!a.active})} className="rounded-lg border px-3 py-1 text-xs">{a.active ? "Nonaktifkan" : "Aktifkan"}</button>}</td></tr>)}</tbody></table>{visible.length===0 && <p className="p-6 text-center text-sm text-slate-500">Belum ada akun yang cocok.</p>}</div></section>
        </>}
      </main>
    </div>
  </div>;
}
