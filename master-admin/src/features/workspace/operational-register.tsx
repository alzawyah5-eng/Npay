"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { adminRequest } from "../accounts/api";
import { SectionLoading } from "./ui";
import type { Page, Section } from "./operations";

const loadOperations = () => import("./operations");
const OperationalWorkspace = dynamic(
  () => loadOperations().then((module) => module.OperationalWorkspace),
  { loading: SectionLoading },
);

export function warmRegister(section: string) {
  if (["wallets", "topups", "customers", "kyc"].includes(section))
    void loadOperations().catch(() => {});
}

export function OperationalRegister({ section, revision }: { section: Section; revision: number }) {
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState("");
  const [loading, load] = useState(true);
  const request = useRef<AbortController | null>(null);
  const read = useCallback(
    async (next?: string) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      load(true);
      setError("");
      try {
        const data = await adminRequest<Page>(
          "workspace/" +
            section +
            (next ? "?cursor=" + encodeURIComponent(next) : ""),
          undefined,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setPage((previous) =>
          next && previous
            ? {
                ...data,
                items: [
                  ...new Map(
                    [...previous.items, ...data.items].map((i) => [i.id, i]),
                  ).values(),
                ],
              }
            : data,
        );
      } catch (e) {
        if (!controller.signal.aborted) {
          setError((e as Error).message);
          if (!next) setPage(null);
        }
      } finally {
        if (!controller.signal.aborted) load(false);
      }
    },
    [section],
  );
  useEffect(() => {
    void read();
    return () => request.current?.abort();
  }, [read, revision]);

  return <OperationalWorkspace section={section} page={page} error={error} loading={loading} read={read} />;
}
