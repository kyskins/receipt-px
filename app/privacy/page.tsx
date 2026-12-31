import { cookies } from "next/headers";
export const metadata = { title: "Privacy" };
export default async function Page() {
  const ru = (await cookies()).get("px-lang")?.value === "ru";
  return (
    <main className="wrap page stack">
      <h1>{ru ? "Приватность" : "Privacy"}</h1>
      <section className="box stack">
        <p>
          {ru
            ? "Сервис хранит привязанные публичные адреса, сведения о сессиях и безопасности, чеки и историю матчей. Для оценки баланса адреса могут передаваться поставщикам блокчейн-данных. Привязка объединяет адреса в одном профиле."
            : "The service stores linked public addresses, session and security records, receipts and match history. Balance checks may send public addresses to blockchain data providers. Connecting wallets associates those addresses with one profile."}
        </p>
        <p>
          {ru
            ? "Проверьте видимость профиля и чека до публикации. Получатель публичной ссылки может сохранить копию. Скрытие баланса не удалит снимки экрана и публичные записи блокчейна."
            : "Check your profile visibility and receipt settings before sharing. Anyone with a public receipt link may save a copy. Hiding a balance later cannot recall screenshots or change public blockchain records."}
        </p>
      </section>
    </main>
  );
}
