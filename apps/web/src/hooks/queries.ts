import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Catalog } from "@/lib/types";

export function useCatalog() {
  return useQuery({ queryKey: ["catalog"], queryFn: () => api.get<Catalog>("/catalog"), staleTime: 10 * 60_000 });
}
