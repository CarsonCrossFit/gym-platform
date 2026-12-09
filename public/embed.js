/* "Book an intro" form for your website.
   <div id="intro-form"></div>
   <script src="https://YOUR-APP/embed.js" data-gym="your-gym" data-target="intro-form" async></script> */
(function () {
  var s = document.currentScript;
  if (!s) return;
  var slug = s.getAttribute("data-gym");
  var base = new URL(s.src).origin;
  var page = new URLSearchParams(location.search);
  var q = new URLSearchParams({ embed: "1" });
  ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "ref", "source"].forEach(function (k) {
    if (page.get(k)) q.set(k, page.get(k));
  });
  if (!q.get("utm_source") && document.referrer) {
    try { var r = new URL(document.referrer).hostname; if (r && r !== location.hostname) q.set("utm_source", r); } catch (e) {}
  }
  var f = document.createElement("iframe");
  f.src = base + "/intro/" + encodeURIComponent(slug) + "?" + q.toString();
  f.title = "Book a free intro";
  f.style.cssText = "width:100%;border:0;min-height:640px;display:block;background:transparent";
  f.setAttribute("allowtransparency", "true");
  var target = document.getElementById(s.getAttribute("data-target") || "");
  if (target) target.appendChild(f); else s.parentNode.insertBefore(f, s);
  window.addEventListener("message", function (e) {
    if (e.origin === base && e.data && e.data.type === "gymos-intro-height" && e.source === f.contentWindow) f.style.height = e.data.height + 20 + "px";
  });
})();
