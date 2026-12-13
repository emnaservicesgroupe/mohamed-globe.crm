import Link from "next/link";
import { staffPage } from "@/app/staff";
import { LINK_STATE } from "@/lib/labels";
import { listLinks, linkState } from "@/server/sharing";
import { Empty, Head, Status, time } from "@/ui/kit";
export const metadata = { title: "Employer links" };
export default async function Page() {
  const { c, t, l } = await staffPage("sharing.manage"), list = await listLinks(c);
  return <><Head title={t("Employer links")} sub={t("Private links where an employer sees the chosen candidates and answers.")}><Link className="btn" href="/sharing/reviews">{t("Employer answers")}</Link><Link className="btn btn-main" href="/candidates">{t("Choose candidates")}</Link></Head>
    {list.length ? <div className="scroll-x rounded-lg border border-line bg-white"><table className="tbl"><thead><tr><th>{t("Title")}</th><th>{t("Employer")}</th><th className="!text-end">{t("Candidates")}</th><th className="!text-end">{t("Answers")}</th><th className="!text-end">{t("Videos played")}</th><th>{t("First opened")}</th><th>{t("Works until")}</th><th>{t("Status")}</th></tr></thead><tbody>{list.map((x) => <tr key={x.l.id}><td><Link className="link" href={`/sharing/${x.l.id}`}>{x.l.title}</Link><div className="text-xs text-mute">{x.by} · {time(x.l.createdAt, l)}</div></td><td>{x.employer}</td><td className="num text-end">{x.candidates}</td><td className="num text-end">{x.decisions}</td><td className="num text-end">{x.videos}</td><td>{time(x.opened, l)}</td><td>{time(x.l.expiresAt, l)}</td><td><Status t={t} code={linkState(x.l)} map={LINK_STATE} /></td></tr>)}</tbody></table></div> : <Empty action={<Link className="btn btn-main" href="/candidates">{t("Choose candidates")}</Link>}>{t("Nothing was shared yet. Choose candidates in the list, then press “Share with an employer”.")}</Empty>}</>;
}
