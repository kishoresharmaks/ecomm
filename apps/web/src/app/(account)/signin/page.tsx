import { redirect } from "next/navigation";

export default async function SigninAliasPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const rawTarget = params.redirect_url ?? params.redirect;
  const target = typeof rawTarget === "string" ? rawTarget : "/account";
  redirect(`/sign-in?redirect_url=${encodeURIComponent(target)}`);
}
