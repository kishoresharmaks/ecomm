import { redirect } from "next/navigation";

export default async function SignupAliasPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const rawTarget = params.redirect_url ?? params.redirect;
  const target = typeof rawTarget === "string" ? rawTarget : "/account";
  redirect(`/sign-up?redirect_url=${encodeURIComponent(target)}`);
}
