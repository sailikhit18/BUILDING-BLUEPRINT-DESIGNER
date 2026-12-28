/* Blueprint Designer – one look everywhere: dark & gold.
 * Runs before the page paints (no flash). Adds a Profile link to app headers for signed-in users. */
(() => {
  const root = document.documentElement;
  root.dataset.theme = "dark";
  document.addEventListener("DOMContentLoaded", () => {
    if (document.body.classList.contains("hx")) return; // the homepage has its own header
    let user = null, session = null;
    try { user = JSON.parse(localStorage.getItem("blueprint-user")); session = JSON.parse(localStorage.getItem("blueprint-session")); } catch { /* private mode */ }
    const header = document.querySelector(".app-header, .editor-header, .site-header");
    if (!header || header.querySelector("[data-account-link]")) return;
    if (!(user && session && session.email === user.email)) return;
    const a = document.createElement("a");
    a.href = "profile.html"; a.dataset.accountLink = ""; a.className = "account-chip";
    a.title = "Your profile";
    const initial = String(user.name || user.email || "·").trim().charAt(0).toUpperCase();
    a.innerHTML = `<span class="account-avatar" aria-hidden="true"></span><span class="account-name"></span>`;
    a.firstChild.textContent = initial;
    a.lastChild.textContent = String(user.name || "Profile").split(" ")[0];
    (header.querySelector(".app-user, .header-actions, .editor-actions") || header).append(a);
  });
})();
