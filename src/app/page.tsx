import { redirect } from "next/navigation";
import { currentCtx } from "@/server/auth";
export default async function Home() { const c = await currentCtx(); redirect(!c ? "/login" : c.user.mustChangePassword ? "/change-password" : c.staff ? "/dashboard" : "/portal"); }
