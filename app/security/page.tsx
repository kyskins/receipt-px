import { cookies } from "next/headers";
export const metadata = { title: "Security" };
export default async function Page() {
  const ru = (await cookies()).get("px-lang")?.value === "ru";
  return (
    <main className="wrap page stack">
      <h1>{ru ? "Безопасность" : "Security"}</h1>
      <section className="box stack">
        <p>
          {ru
            ? "Для входа нужна только подпись сообщения. Комиссии и перевода средств нет. Проверьте домен и адрес. Отклоните запрос, если предлагают перевести токены, дать разрешение на списание или ввести секретную фразу."
            : "Sign-in asks for a message signature. It costs no gas and transfers no funds. Verify the domain and wallet before signing. Reject any login prompt asking to transfer tokens, grant spending rights or enter a recovery phrase."}
        </p>
        <p>
          {ru
            ? "Депозиты Devnet оформляются отдельными транзакциями с тестовыми токенами. При потере устройства завершите все сессии в профиле и отзовите ключи API."
            : "Devnet deposits are separate transactions with test tokens. If a device is lost, end all sessions from your profile and revoke API keys."}
        </p>
      </section>
    </main>
  );
}
