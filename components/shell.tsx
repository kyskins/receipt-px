"use client";
import { Claim, Sound } from "./account";
import {
  useCallback,
  useEffect,
  useState,
  createContext,
  useContext,
  useRef,
} from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { WalletClient, Signer } from "./wallet";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { themeKey, type Theme } from "@/lib/theme";
import { Copy } from "pixelarticons/react/Copy.js";
import { Menu } from "pixelarticons/react/Menu.js";

import { Logout as LogOut } from "pixelarticons/react/Logout.js";
import { Check } from "pixelarticons/react/Check.js";
import dynamic from "next/dynamic";
import { MotionConfig } from "motion/react";
import { ThemeProvider } from "next-themes";
import { Toaster, toast as notify } from "sonner";
import { Avatar, ThemeSwitch } from "./ui/pixel";
import { Search } from "pixelarticons/react/Search.js";
const WalletBridge = dynamic(() => import("./wallet"), { ssr: false });
const Palette = dynamic(() => import("./ui/command"), { ssr: false });
function referral(value?: string) {
  try {
    if (value) localStorage.setItem("px-ref", value);
    return localStorage.getItem("px-ref") || undefined;
  } catch {
    return undefined;
  }
}
const toast = (text: string) => {
  notify(text);
};
import bs58 from "bs58";
import { walletWait } from "@/lib/wallet-wait";
import { MultiWalletModal, type MobileSign } from "./wallet-chooser";

import type { SignInput } from "@/lib/siws";
import { Modal } from "./ui";
import { localDestination } from "@/lib/guards";
import { short } from "@/lib/model";
type Me = {
  username: string | null;
  signedWallet: string | null;
  primarySolanaWallet: string | null;
  label: string;
  sfxEnabled: boolean;
  sfxVolume: number;
  viewAs: { id: string; username: string | null; walletAddress: string } | null;
  badge?: { id: string; content: string };
  id: string;
  walletAddress: string;
  role: string;
  sol: number | null;
  xp: number;
};
export async function api<T = unknown>(
  path: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(
    "/api/" + path,
    body === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          body: JSON.stringify(body),
          headers: { "Content-Type": "application/json" },
        },
  );
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Request failed");
  return data;
}
export function useData<T>(path: string, interval = false) {
  return useQuery({
    queryKey: [path],
    queryFn: () => api<T>(path),
    refetchInterval: interval ? 30000 : false,
    retry: 1,
  });
}
export type Translate = (ru: string, en: string) => string;
const Context = createContext<{
  t: Translate;
  me?: Me | null;
  busy?: boolean;
  installed?: boolean;
  login: () => void;
  link: () => void;
  logout: () => void;
  toast: (text: string) => void;
}>({
  t: (r) => r,
  login: () => {},
  link: () => {},
  logout: () => {},
  toast: () => {},
});
export const useApp = () => useContext(Context);
export function useAction(describe?: (error: unknown) => string) {
  const { toast, t } = useApp(),
    client = useQueryClient(),
    [busy, set] = useState(false);
  async function run<T>(
    path: string,
    body: unknown,
    done?: (result: T) => void,
  ) {
    if (busy) return;
    set(true);
    try {
      const result = await api<T>(path, body);
      await client.invalidateQueries();
      done?.(result);
      toast(t("Готово", "Done"));
    } catch (e) {
      toast(describe ? describe(e) : (e as Error).message);
    } finally {
      set(false);
    }
  }
  return { busy, run };
}
export function Mark() {
  return (
    <svg viewBox="0 0 28 32" className="mark" aria-hidden>
      <path fill="currentColor" d="M1 0h26v31l-5-4-4 4-4-4-4 4-4-4-5 4z" />
      <path stroke="#141414" strokeWidth="3" d="M6 7h16M6 13h13M6 20h7m4 0h5" />
    </svg>
  );
}
export function CopyText({ text, label }: { text: string; label?: string }) {
  const [ok, set] = useState(false);
  const { t } = useApp();
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          notify.success(t("Скопировано", "Copied"));
        } catch {
          notify.error(t("Буфер обмена недоступен", "Clipboard unavailable"));
          return;
        }
        set(true);
        setTimeout(() => set(false), 1800);
      }}
      aria-label={
        t("Копировать ", "Copy ") +
        (label?.trim().replace(/^Copy /, "") || short(text))
      }
      className="copy mono"
    >
      {label || short(text)}
      {ok ? <Check className="pixel-icon" /> : <Copy className="pixel-icon" />}
    </button>
  );
}
export function Shell({
  children,
  lang,
  nonce,
  initialTheme,
}: {
  children: React.ReactNode;
  lang: string;
  nonce?: string;
  initialTheme: Theme;
}) {
  const [client] = useState(() => new QueryClient());
  return (
    <ThemeProvider
      nonce={nonce}
      attribute="data-theme"
      defaultTheme={initialTheme}
      enableSystem={false}
      enableColorScheme={false}
      storageKey={themeKey}
    >
      <MotionConfig reducedMotion="user">
        <Toaster
          position="bottom-right"
          theme="system"
          toastOptions={{ className: "pxToast" }}
        />
        <QueryClientProvider client={client}>
          <Frame lang={lang}>{children}</Frame>
        </QueryClientProvider>
      </MotionConfig>
    </ThemeProvider>
  );
}
function Frame({
  children,
  lang,
}: {
  children: React.ReactNode;
  lang: string;
}) {
  const t: Translate = (ru, en) => (lang === "ru" ? ru : en);
  const [wallet, publish] = useState<WalletClient>();
  const { address, disconnect } = wallet ?? {};
  const { data: me, refetch } = useData<Me | null>("auth/me", true);
  const policy = useData<{
    flags: Record<string, boolean>;
    config: { banner: string };
  }>("policy", true).data;
  const [modal, setModal] = useState(""),
    [busy, setBusy] = useState(false),
    [palette, showPalette] = useState(false);
  const router = useRouter(),
    path = usePathname(),
    client = useQueryClient();
  const [changed, change] = useState(""),
    [onboard, claim] = useState(false);
  const previous = useRef(""),
    signing = useRef(false),
    wasAuthenticated = useRef(false);
  useEffect(() => {
    if (me) wasAuthenticated.current = true;
    if (
      me === null &&
      wasAuthenticated.current &&
      !signing.current &&
      /^\/(admin|profile|battles|band4band)(\/|$)/.test(path)
    ) {
      client.clear();
      location.replace(new URL("/connect", location.origin));
    }
  }, [me, path, client]);
  const logout = useCallback(async () => {
    previous.current = "";
    try {
      await api("auth/logout", {});
      client.clear();
      await disconnect?.().catch(() => undefined);
      location.replace(new URL("/", location.origin));
    } catch {
      toast("Logout failed · Retry");
    }
  }, [client, disconnect]);
  useEffect(() => {
    const toggle = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.code === "KeyK") {
        event.preventDefault();
        if (!document.querySelector('[role="dialog"]') || palette)
          showPalette((v) => !v);
      }
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, [palette]);
  useEffect(() => {
    const a = address;
    if (modal === "link") return;
    if (signing.current || me === undefined) return;
    if (
      me &&
      a &&
      a !== (me.signedWallet ?? me.walletAddress) &&
      a !== previous.current
    ) {
      change(a);
      previous.current = a;
    } else if (a) {
      previous.current = a;
      if (a === me?.signedWallet) change("");
    } else if (!a && previous.current && me) {
      change("disconnected");
      previous.current = "";
    }
  }, [address, me, modal]);
  useEffect(() => {
    if (
      me?.badge &&
      localStorage.getItem("px-award-" + me.id) !== me.badge.id
    ) {
      toast(me.badge.content);
      localStorage.setItem("px-award-" + me.id, me.badge.id);
    }
  }, [me]);
  useEffect(() => {
    if (me && !me.username && sessionStorage.getItem("px-onboard")) {
      sessionStorage.removeItem("px-onboard");
      claim(true);
    }
  }, [me]);
  function openLink() {
    if (me?.viewAs) return;
    change("");
    setModal("link");
  }
  function login() {
    setModal("choose");
  }
  async function authorize(
    signer: Signer,
    publicKey: string,
    mobile?: MobileSign,
  ) {
    if (signing.current) return;
    const linking = modal === "link";
    if (linking && (!me || me.viewAs)) throw Error("Sign in first");
    if (!signer.accounts().includes(publicKey)) throw Error("Wallet changed");
    setBusy(true);
    signing.current = true;
    try {
      if ("ethereum" in signer) {
        const id = await signer.chainId();
        const { chains } = await api<{
          chains: {
            id: string;
            chainIdNumeric: number;
            supportsAuth: boolean;
          }[];
        }>("chains");
        const network = chains.find(
          (c) => c.supportsAuth && c.chainIdNumeric === id,
        )?.id;
        if (!network) throw Error("Select Ethereum Mainnet");
        const args = {
          chainFamily: "EVM",
          address: publicKey,
          network,
          intent: linking ? "LINK" : "LOGIN",
        };
        const { message, nonce } = await api<{
          message: string;
          nonce: string;
        }>("wallets/auth/nonce", args);
        mobile?.signal.throwIfAborted();
        mobile?.stage("phone");
        const signingRequest = signer.signIn(publicKey, message, id);
        const signature = mobile
          ? await walletWait(
              signingRequest,
              mobile.signal,
              90000,
              "Wallet response timeout",
            )
          : await signingRequest;
        mobile?.signal.throwIfAborted();
        mobile?.stage("verify");
        await api(linking ? "wallets/link/verify" : "wallets/auth/verify", {
          ...args,
          provider: signer.name,
          signature,
          nonce,
          ref: referral(),
        });
        if (!linking) {
          previous.current = publicKey.toLowerCase();
          wallet?.activate(signer, publicKey);
          change("");
        }
      } else {
        const prefix = linking ? "wallets/link" : "auth";
        const { input, nonce } = await api<{ input: SignInput; nonce: string }>(
          prefix + "/nonce",
          { publicKey },
        );
        const { signature, format } = await signer.sign(
          publicKey,
          input,
          linking ? me?.walletAddress : undefined,
        );
        if (!signer.accounts().includes(publicKey))
          throw Error("Wallet changed");
        const name = signer.name.toUpperCase().split(" · ")[0];
        await api(prefix + "/verify", {
          provider: [
            "PHANTOM",
            "BACKPACK",
            "SOLFLARE",
            "METAMASK",
            "LEDGER",
          ].includes(name)
            ? name
            : "OTHER",
          publicKey,
          signature: bs58.encode(signature),
          format,
          nonce,
          ref: referral(),
        });
        if (!linking && !signer.hardware) {
          previous.current = publicKey;
          wallet?.activate(signer, publicKey);
        }
        change("");
      }
      if (linking) {
        await client.invalidateQueries({ queryKey: ["wallets"] });
        void client.invalidateQueries({
          predicate: (q) => q.queryKey[0] !== "wallets",
        });
        toast(t("Кошелёк привязан", "Wallet linked"));
        return;
      }
      if (me)
        client.removeQueries({ predicate: (q) => q.queryKey[0] !== "auth/me" });

      const validated = await refetch();
      if (
        validated.data?.signedWallet !==
          ("ethereum" in signer ? publicKey.toLowerCase() : publicKey) ||
        !signer.accounts().includes(publicKey)
      ) {
        await api("auth/logout", {});
        client.clear();
        throw Error("Session not confirmed");
      }
      notify.success(
        signer.name + t(" · Вход подтверждён", " · Sign-in verified"),
      );
      setModal("");
      if (
        !validated.data.username &&
        !localStorage.getItem("px-claimed-" + validated.data.id)
      ) {
        if (path === "/connect") sessionStorage.setItem("px-onboard", "1");
        else claim(true);
      }
      const next = new URLSearchParams(location.search).get("next");
      if (path === "/connect") location.assign(localDestination(next));
    } finally {
      setBusy(false);
      signing.current = false;
    }
  }
  useEffect(() => {
    const ref = new URLSearchParams(location.search).get("ref");
    if (ref && /^[a-z0-9]{1,40}$/i.test(ref)) referral(ref);
  }, []);
  const closeMenu = () => setModal("");
  const nav = (
    <>
      {[
        ["Band4Band", "/band4band"],
        [t("Эфир", "Watch"), "/watch"],
        [t("Ставки", "Stakes"), "/stakes"],
        [t("Чеки", "Receipts"), "/receipt"],
        [t("Сквады", "Squads"), "/squads"],
        [t("Зал", "Hall"), "/hall"],
        [t("Баттлы", "Battles"), "/battles"],
        [t("Рейтинг", "Leaderboard"), "/leaderboard"],

        ["Docs", "/docs"],
      ].map(([v, href]) => (
        <Link
          onNavigate={closeMenu}
          className={path.startsWith(href) ? "lime" : ""}
          key={href}
          href={href}
        >
          {v}
        </Link>
      ))}
    </>
  );
  const brand = (
    <Link className="brand" href="/">
      <Mark />
      RECEIPT<span>.PX</span>
    </Link>
  );
  return (
    <Context.Provider
      value={{
        t,
        me,
        login,
        link: openLink,
        logout,
        toast,
        busy,
        installed:
          wallet && !!(wallet.options.length || wallet.ethereum.length),
      }}
    >
      <WalletBridge publish={publish} />
      <header>
        <div className="wrap bar">
          {brand}
          <nav>{nav}</nav>
          <div className="tools">
            <Sound />
            <button
              className="find"
              aria-label={t("Быстрый поиск", "Quick search")}
              onClick={() => showPalette(true)}
            >
              <Search className="pixel-icon" />
              <kbd>⌘ K</kbd>
            </button>

            <button
              className="lang"
              title={t("Switch to English", "Переключить на русский")}
              aria-label={t("Switch to English", "Switch to Russian")}
              onClick={() => {
                document.cookie =
                  "px-lang=" +
                  t("en", "ru") +
                  "; Path=/; Max-Age=31536000; SameSite=Lax";
                location.reload();
              }}
            >
              {lang.toUpperCase()}
            </button>
            <ThemeSwitch label={t("Сменить тему", "Change theme")} />
            {me ? (
              <button onClick={() => setModal("profile")}>
                <Avatar address={me.walletAddress} />
                <span className="memberAddr">{me.label}</span>
                <span className="memberXp">{me.xp} XP</span>
                {me.primarySolanaWallet && (
                  <span className="desktop">
                    {me.sol?.toFixed(2) ?? "—"} SOL
                  </span>
                )}
              </button>
            ) : (
              <button
                className="primary"
                disabled={busy || !wallet}
                onClick={login}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
                  aria-hidden
                  fill="currentColor"
                >
                  <path
                    fillRule="evenodd"
                    d="M2 5h2V3h15v4h3v14H2zm2 0v2h13V5zM4 9v10h16v-3h-6v-5h6V9zm12 4v1h4v-1z"
                  />
                </svg>
                <span className="desktop">
                  {busy ? t("Вход…", "Signing…") : t("Подключить", "Connect")}
                </span>
                {t("Кошелёк", "Wallet")}
              </button>
            )}
            <button
              className="icon mobile"
              aria-label="Menu"
              onClick={() => setModal("menu")}
            >
              <Menu className="pixel-icon" />
            </button>
          </div>
        </div>
      </header>
      {me?.viewAs && (
        <div className="viewOnly between">
          <b>
            {t("РЕЖИМ ПРОСМОТРА", "READ-ONLY VIEW")} @
            {me.viewAs.username || short(me.viewAs.walletAddress)} ·{" "}
            {t("ИЗМЕНЕНИЯ ОТКЛЮЧЕНЫ", "CHANGES DISABLED")}
          </b>
          <button
            onClick={() =>
              api("admin/view/exit", {})
                .then(async () => {
                  await client.invalidateQueries();
                  router.replace("/admin");
                })
                .catch((e) => toast(e.message))
            }
          >
            Exit view
          </button>
        </div>
      )}
      {me && modal !== "link" && changed && !me.viewAs && (
        <div className="box between">
          <span>
            {changed === "disconnected"
              ? t("Кошелёк отключён", "Wallet disconnected")
              : t("Аккаунт изменился", "Wallet changed") +
                " · " +
                short(changed)}
          </span>
          <div className="row">
            <button onClick={openLink}>Link wallet</button>
            <button onClick={login}>Switch session</button>
            <button onClick={logout}>Sign out</button>
            <button onClick={() => change("")}>Keep session</button>
          </div>
        </div>
      )}
      {me && onboard && !me.username && (
        <Modal
          title={t("Заберите свой @username", "Claim your @username")}
          close={() => claim(false)}
        >
          <Claim close={() => claim(false)} />
          <button
            onClick={() => {
              localStorage.setItem("px-claimed-" + me.id, "1");
              claim(false);
            }}
          >
            {t("Позже", "Maybe later")}
          </button>
        </Modal>
      )}
      {policy?.config.banner && (
        <div className="maintenance">{policy.config.banner}</div>
      )}
      {policy?.flags.maintenance && (
        <div className="maintenance">
          {t(
            "Технические работы. Создание чеков и баттлов приостановлено.",
            "Maintenance. New receipts and battles are paused.",
          )}
        </div>
      )}
      <div className="pageEnter" key={path}>
        {children}
      </div>
      <footer>
        <div className="wrap stack">
          <div className="between">
            <div className="row">{brand}</div>
            <div className="row">
              {nav}
              <Link href="/lab">Lab</Link>
            </div>
          </div>
          <div className="row">
            <Link href="/security">{t("Безопасность", "Security")}</Link>
            <Link href="/privacy">{t("Приватность", "Privacy")}</Link>
            <Link href="/terms">{t("Условия", "Terms")}</Link>
          </div>
          <p>
            {t(
              "Аналитика для справки. Не является финансовой рекомендацией. Sandbox использует тестовые кредиты. Devnet работает с тестовыми токенами.",
              "For information only. This is not financial advice. Sandbox uses test credits. Devnet uses test tokens.",
            )}
          </p>
        </div>
      </footer>
      {palette && <Palette close={() => showPalette(false)} />}
      {modal && (
        <Modal
          close={() => {
            if (!signing.current) setModal("");
          }}
          title={
            modal === "link"
              ? t("Привязать кошелёк", "Link another wallet")
              : modal === "menu"
                ? "RECEIPT.PX"
                : modal === "profile"
                  ? t("Кошелёк", "Wallet")
                  : t("Подключить кошелёк", "Connect wallet")
          }
        >
          {modal === "menu" ? (
            <>
              {nav}
              <Link href="/lab" onNavigate={closeMenu}>
                Lab
              </Link>
              <Sound />
              <button
                onClick={() => {
                  setModal("");
                  showPalette(true);
                }}
              >
                {t("Поиск", "Search")}
              </button>
            </>
          ) : modal === "profile" && me ? (
            <>
              <b>{me.label}</b>
              <CopyText text={me.walletAddress} />
              <button onClick={openLink} disabled={!!me.viewAs}>
                {t("Привязать кошелёк", "Link another wallet")}
              </button>
              {me.primarySolanaWallet && <p>{me.sol ?? "—"} SOL</p>}
              <Link href="/profile" onNavigate={closeMenu}>
                {t("Профиль", "Profile")}
              </Link>
              {me.role !== "USER" && (
                <Link href="/admin" onNavigate={closeMenu}>
                  Admin
                </Link>
              )}
              <button onClick={logout}>
                <LogOut className="pixel-icon" />
                {t("Выйти", "Log out")}
              </button>
            </>
          ) : (
            <MultiWalletModal
              key={modal}
              wallet={wallet}
              linking={modal === "link"}
              close={closeMenu}
              external={async (provider, chainFamily, result) => {
                if (signing.current) return;
                signing.current = true;
                setBusy(true);
                try {
                  const linking = modal === "link";
                  const r = await api<{ address: string }>(
                    linking ? "wallets/link/verify" : "wallets/auth/verify",
                    { provider, chainFamily, ...result },
                  );
                  if (!linking) {
                    client.removeQueries({
                      predicate: (q) => q.queryKey[0] !== "auth/me",
                    });
                    const current = await refetch();
                    if (current.data?.signedWallet !== r.address)
                      throw Error("Session changed");
                    if (!current.data.username) claim(true);
                    if (path === "/connect")
                      location.assign(
                        localDestination(
                          new URLSearchParams(location.search).get("next"),
                        ),
                      );
                  }
                  await client.invalidateQueries();
                  setModal("");
                  change("");
                  notify.success(
                    provider + " · " + (linking ? "Linked" : "Verified"),
                  );
                } finally {
                  signing.current = false;
                  setBusy(false);
                }
              }}
              authorize={authorize}
            />
          )}
        </Modal>
      )}
    </Context.Provider>
  );
}
