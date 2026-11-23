import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { requireUserFromRequest } from "@/lib/require-dashboard-user";
import { FieldValue } from "firebase-admin/firestore";

export const dynamic = "force-dynamic";

type Role = "admin" | "admin_cafe" | "operational";
type Platform = "web" | "android" | "both";
const roles: Role[] = ["admin", "admin_cafe", "operational"];
const platforms: Platform[] = ["web", "android", "both"];

function reply(error: string, status: number) {
  return Response.json({ success: false, error }, { status, headers: { "Cache-Control": "no-store" } });
}

async function actor(request: Request) {
  const user = await requireUserFromRequest(request);
  const role = String(user.profile.role);
  if (role !== "admin" && role !== "admin_cafe") return null;
  const cafeId = typeof user.profile.cafeId === "string" ? user.profile.cafeId : null;
  if (role === "admin_cafe" && !cafeId) return null;
  return { uid: user.uid, role, cafeId };
}

function canManage(role: string, cafeId: string | null, targetRole: string, targetCafe: string | null) {
  if (role === "admin") return true;
  return targetRole === "operational" && Boolean(cafeId) && targetCafe === cafeId;
}

function normalizedPlatform(value: unknown, role: Role): Platform {
  const fallback = role === "operational" ? "android" : "web";
  return typeof value === "string" && platforms.includes(value as Platform) ? value as Platform : fallback;
}

async function validateCafe(cafeId: string | null) {
  return !!cafeId && (await adminDb.collection("cafes").doc(cafeId).get()).exists;
}

export async function GET(request: Request) {
  try {
    const current = await actor(request);
    if (!current) return reply("Tidak memiliki akses manajemen akun.", 403);
    const users = await adminDb.collection("users").limit(500).get();
    const accounts = users.docs.map((doc) => {
      const data = doc.data();
      const role = String(data.role ?? "");
      const cafeId = typeof data.cafeId === "string" && data.cafeId ? data.cafeId : null;
      return {
        uid: doc.id, name: String(data.name ?? ""), email: String(data.email ?? ""),
        role, cafeId, active: data.active !== false,
        platformAccess: normalizedPlatform(data.platformAccess, role as Role),
      };
    }).filter((u) => canManage(current.role, current.cafeId, u.role, u.cafeId));
    const cafesSnapshot = current.role === "admin" ? await adminDb.collection("cafes").get() : null;
    const cafes = cafesSnapshot ? cafesSnapshot.docs.map((doc) => ({ id: doc.id, name: String(doc.data().name ?? doc.id) }))
      : [{ id: current.cafeId!, name: current.cafeId! }];
    return Response.json({ success: true, accounts, cafes, scope: current.role }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("ACCOUNTS GET", err);
    return reply("Gagal memuat akun.", 500);
  }
}

export async function POST(request: Request) {
  try {
    const current = await actor(request);
    if (!current) return reply("Tidak memiliki akses.", 403);
    const data = await request.json();
    const name = String(data.name ?? "").trim();
    const email = String(data.email ?? "").trim().toLowerCase();
    const password = String(data.password ?? "");
    const role = String(data.role ?? "") as Role;
    const cafeId = role === "admin" ? null : String(data.cafeId ?? "").trim();
    const platformAccess = normalizedPlatform(data.platformAccess, role);
    if (name.length < 2 || name.length > 100) return reply("Nama harus 2–100 karakter.", 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply("Email tidak valid.", 400);
    if (password.length < 12 || password.length > 128) return reply("Password minimal 12 karakter.", 400);
    if (!roles.includes(role)) return reply("Role tidak valid.", 400);
    if (!platforms.includes(platformAccess)) return reply("Akses platform tidak valid.", 400);
    if (role !== "operational" && platformAccess !== "web") return reply("Role Admin hanya untuk web. Android khusus Operator.", 400);
    if (!canManage(current.role, current.cafeId, role, cafeId)) return reply("Tidak diizinkan membuat role/kafe tersebut.", 403);
    if (role !== "admin" && !(await validateCafe(cafeId))) return reply("Cafe tidak ditemukan.", 400);
    const authUser = await adminAuth.createUser({ email, password, displayName: name, disabled: false });
    try {
      await adminDb.collection("users").doc(authUser.uid).set({
        name, email, role, cafeId, platformAccess, active: true,
        createdAt: FieldValue.serverTimestamp(), createdBy: current.uid,
        updatedAt: FieldValue.serverTimestamp(),
      });
    } catch (err) {
      await adminAuth.deleteUser(authUser.uid).catch(console.error);
      throw err;
    }
    return Response.json({ success: true, uid: authUser.uid });
  } catch (err) {
    console.error("ACCOUNTS POST", err);
    const code = typeof err === "object" && err !== null && "code" in err ? String(err.code) : "";
    return reply(code === "auth/email-already-exists" ? "Email sudah digunakan." : "Gagal membuat akun.", code === "auth/email-already-exists" ? 409 : 500);
  }
}

export async function PATCH(request: Request) {
  try {
    const current = await actor(request);
    if (!current) return reply("Tidak memiliki akses.", 403);
    const data = await request.json();
    const uid = String(data.uid ?? "").trim();
    if (!uid || uid === current.uid) return reply("Tidak boleh mengubah akun sendiri.", 400);
    const ref = adminDb.collection("users").doc(uid);
    const snapshot = await ref.get();
    if (!snapshot.exists) return reply("Akun tidak ditemukan.", 404);
    const previous = snapshot.data()!;
    const previousRole = String(previous.role ?? "");
    const previousCafe = typeof previous.cafeId === "string" ? previous.cafeId : null;
    if (!canManage(current.role, current.cafeId, previousRole, previousCafe)) return reply("Akun di luar kewenangan.", 403);
    // Existing admin tidak boleh dinonaktifkan atau diturunkan role lewat UI ini.
    if (previousRole === "admin") return reply("Akun Admin Pusat tidak dapat diubah di halaman ini.", 403);
    const role = String(data.role ?? previousRole) as Role;
    const cafeId = role === "admin" ? null : String(data.cafeId ?? previousCafe ?? "").trim();
    const active = data.active === undefined ? previous.active !== false : data.active === true;
    const name = String(data.name ?? previous.name ?? "").trim();
    const platformAccess = normalizedPlatform(data.platformAccess ?? previous.platformAccess, role);
    if (!roles.includes(role) || name.length < 2 || name.length > 100) return reply("Nama atau role tidak valid.", 400);
    if (!platforms.includes(platformAccess) || (role !== "operational" && platformAccess !== "web")) return reply("Akses platform tidak valid.", 400);
    if (!canManage(current.role, current.cafeId, role, cafeId)) return reply("Role atau kafe tidak diizinkan.", 403);
    if (role !== "admin" && !(await validateCafe(cafeId))) return reply("Cafe tidak ditemukan.", 400);
    // Disable pada Firebase Auth dan pemeriksaan aktif di API memperkecil jeda akses.
    await adminAuth.updateUser(uid, { displayName: name, disabled: !active });
    await ref.update({ name, role, cafeId, platformAccess, active, updatedAt: FieldValue.serverTimestamp(), updatedBy: current.uid });
    if (!active) await adminAuth.revokeRefreshTokens(uid);
    return Response.json({ success: true });
  } catch (err) {
    console.error("ACCOUNTS PATCH", err);
    return reply("Gagal memperbarui akun.", 500);
  }
}
