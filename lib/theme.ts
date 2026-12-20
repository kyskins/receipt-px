export const themeKey = "px-theme";
export type Theme = "light" | "dark";
const cookieOptions = "; Path=/; Max-Age=31536000; SameSite=Lax";

export function saveThemeCookie(theme: Theme) {
  try {
    document.cookie = themeKey + "=" + theme + cookieOptions;
  } catch {
    // Storage restrictions must not prevent the in-page switch.
  }
}

// Runs in the head before body paint. Older installations only used localStorage.
// Keep this script static: the server preference is already on <html>.
export const themeBootstrap = `(function(){
  try {
    var root = document.documentElement;
    var saved = localStorage.getItem("${themeKey}");
    if (saved !== "light" && saved !== "dark") {
      if (saved !== null) localStorage.removeItem("${themeKey}");
      return;
    }
    if (root.dataset.theme !== saved) {
      root.dataset.theme = saved;
      document.cookie = "${themeKey}=" + saved + "${cookieOptions}";
    }
  } catch (_) {}
})();`;
