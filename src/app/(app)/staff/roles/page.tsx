import { notFound } from "next/navigation";
import { rolePermissionsAction } from "@/app/actions";
import { staffPage } from "@/app/staff";
import { db, s } from "@/db";
import { ROLE } from "@/lib/labels";
import { PERMISSIONS, STAFF_ROLES } from "@/lib/perms";
import { ActionForm, Save } from "@/ui/client";
import { Head } from "@/ui/kit";
export default async function Page() {
  const { c, t } = await staffPage("staff.manage"); if (c.user.role !== "SUPER_ADMIN") notFound(); const rp = await db.select().from(s.rolePermissions);
  return <><Head title={t("What each role may do")} sub={t("The Super Admin always has everything. Changes work at once for everybody with the role.")} /><div className="grid gap-4 lg:grid-cols-2">{STAFF_ROLES.filter((r) => r !== "SUPER_ADMIN").map((r) => <details key={r} className="card"><summary className="font-semibold text-navy">{t(ROLE[r])} ({rp.filter((x) => x.role === r).length})</summary><ActionForm action={rolePermissionsAction} className="mt-2"><input type="hidden" name="role" value={r} />{Object.entries(PERMISSIONS).map(([p, label]) => <label key={p} className="flex items-center gap-2 py-0.5"><input type="checkbox" name="perm" value={p} defaultChecked={rp.some((x) => x.role === r && x.permission === p)} className="size-4 accent-navy" />{t(label)}</label>)}<div className="mt-3"><Save /></div></ActionForm></details>)}</div></>;
}
