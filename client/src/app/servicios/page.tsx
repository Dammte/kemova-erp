import { redirect } from "next/navigation";

type Search = Promise<Record<string, string | string[] | undefined>>;

/** «Servicios» is now the «Lista» view of Tarifas; old links keep their filters. */
export default async function ServicesRoute({ searchParams }: { searchParams: Search }) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === "string") query.set(key, value);
  }
  query.set("vista", "lista");
  redirect(`/tarifas?${query}`);
}
