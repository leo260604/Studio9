import { createContext, useContext, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import type { User } from "@/lib/types";

interface AuthState {
  user: User | null;
  permissions: string[];
  isLoading: boolean;
  can: (permission: string) => boolean;
  isAdmin: boolean;
  isSysAdmin: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return await api.get<{ user: User; permissions: string[] }>("/auth/me");
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 5 * 60_000,
  });
  const permissions = data?.permissions ?? [];
  const value: AuthState = {
    user: data?.user ?? null,
    permissions,
    isLoading,
    can: (p) => permissions.includes(p),
    isAdmin: permissions.includes("booking:manage:all"),
    isSysAdmin: permissions.includes("user:manage"),
    login: async (email, password) => {
      await api.post("/auth/login", { email, password });
      const me = await api.get<{ user: User; permissions: string[] }>("/auth/me");
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
      qc.setQueryData(["me"], me);
    },
    logout: async () => {
      await api.post("/auth/logout");
      qc.setQueryData(["me"], null);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
    },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth außerhalb des AuthProvider");
  return ctx;
}
