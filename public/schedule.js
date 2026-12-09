/* Class schedule for your website.
   <div id="class-schedule"></div>
   <script src="https://YOUR-APP/schedule.js" data-gym="your-gym" data-target="class-schedule" async></script>
   Optional: data-program="crossfit" to show one program only. */
(function () {
  var s = document.currentScript;
  if (!s) return;
  var slug = s.getAttribute("data-gym");
  var base = new URL(s.src).origin;
  var q = new URLSearchParams();
  if (s.getAttribute("data-program")) q.set("program", s.getAttribute("data-program"));
  var f = document.createElement("iframe");
  f.src = base + "/embed/" + encodeURIComponent(slug) + "/schedule" + (q.toString() ? "?" + q.toString() : "");
  f.title = "Class schedule";
  f.loading = "lazy";
  f.style.cssText = "width:100%;border:0;min-height:520px;display:block;background:transparent";
  f.setAttribute("allowtransparency", "true");
  var target = document.getElementById(s.getAttribute("data-target") || "");
  if (target) target.appendChild(f); else s.parentNode.insertBefore(f, s);
  window.addEventListener("message", function (e) {
    if (e.origin === base && e.data && e.data.type === "gymos-intro-height" && e.source === f.contentWindow) f.style.height = e.data.height + 20 + "px";
  });
})();
