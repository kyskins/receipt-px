"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Coins } from "pixelarticons/react/Coins.js";
import { Check } from "pixelarticons/react/Check.js";
import { short } from "@/lib/model";
import { api, useApp } from "./shell";

type Grant = {
  amount: number;
  balance: number | null;
  status: "ready" | "pending" | "confirmed" | "failed";
  signature: string | null;
  nextAt: number | null;
};

export function TestTokens({ wallet, mint }: { wallet: string; mint: string }) {
  const { t, me } = useApp();
  const client = useQueryClient();
  const key = ["devnet-grant", me?.id, wallet, mint];
  const path = "stakes/faucet";
  const eligible = me?.signedWallet === wallet && !me?.viewAs;
  const query = useQuery({
    queryKey: key,
    queryFn: () => api<Grant>(path),
    enabled: eligible,
    retry: false,
    refetchInterval: ({ state }) =>
      state.data?.status === "pending" ? 4000 : 60000,
  });
  const claim = useMutation({
    mutationFn: () => api<Grant>(path, {}),
    retry: false,
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, data);
    },
    onError: () => void query.refetch(),
  });
  const data = query.data;
  const pending = claim.isPending || data?.status === "pending";
  const confirmed = data?.status === "confirmed";
  const timeslot = data?.nextAt
    ? new Date(data.nextAt).toLocaleString(t("ru-RU", "en-GB"), {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  const retry = query.isError && !pending;
  return (
    <section
      className="box between tokenFaucet"
      aria-label={t("Тестовые токены", "Test tokens")}
    >
      <div className="faucetInfo" aria-live="polite">
        <strong className="mono">
          {data?.balance == null
            ? "—"
            : data.balance.toLocaleString("en-US", {
                maximumFractionDigits: 6,
              })}{" "}
          TEST SPL
          <small> · {short(wallet)}</small>
        </strong>
        <small>
          {!eligible
            ? t(
                "Войдите основным кошельком.",
                "Sign in with your primary wallet.",
              )
            : pending
              ? t(
                  "Ждём подтверждения Devnet…",
                  "Waiting for Devnet confirmation…",
                )
              : confirmed
                ? t("Следующая выдача", "Next claim") + " · " + timeslot
                : data?.status === "failed"
                  ? t(
                      "Перевод не прошёл. Повторите запрос.",
                      "Transfer failed. Please retry.",
                    )
                  : t(
                      "100 токенов раз в 24 часа. Адрес будет виден в Devnet.",
                      "100 tokens every 24 hours. Your address will be public on Devnet.",
                    )}
        </small>
        {!confirmed && !pending && (claim.error || query.error) && (
          <small className="error" role="alert">
            {(claim.error ?? query.error)?.message}
          </small>
        )}
        <div className="row">
          {data?.signature && (
            <a
              target="_blank"
              rel="noopener noreferrer"
              href={`https://explorer.solana.com/tx/${data.signature}?cluster=devnet`}
            >
              {t("Транзакция", "View transaction")} ↗
            </a>
          )}
          <a
            href="https://faucet.solana.com/"
            target="_blank"
            rel="noopener noreferrer"
          >
            {t("Получить тестовые SOL для комиссий", "Get Devnet SOL for fees")}{" "}
            ↗
          </a>
        </div>
      </div>
      <button
        type="button"
        className={confirmed ? "" : "primary"}
        disabled={
          !eligible || pending || confirmed || (query.isLoading && !data)
        }
        onClick={() => (retry ? void query.refetch() : claim.mutate())}
      >
        {confirmed ? (
          <Check className="pixel-icon" />
        ) : (
          <Coins className="pixel-icon" />
        )}
        {pending
          ? t("Подтверждение…", "Confirming…")
          : confirmed
            ? t("Токены получены", "Tokens claimed")
            : retry
              ? t("Обновить статус", "Retry status")
              : t("Получить тестовые токены", "Get Test Tokens")}
      </button>
    </section>
  );
}
