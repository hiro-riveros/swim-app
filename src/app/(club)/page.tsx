"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useSession } from "@/lib/session";

const HOME = { admin: "/agenda", coach: "/hoy", swimmer: "/semana" } as const;

export default function HomePage() {
  const { role } = useSession();
  const router = useRouter();
  useEffect(() => router.replace(HOME[role]), [role, router]);
  return null;
}
