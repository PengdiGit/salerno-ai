(function () {
  var sb = getSupabaseClient();
  var loginWrap = document.getElementById("login-wrap");
  var editorWrap = document.getElementById("editor-wrap");
  var loginStatus = document.getElementById("login-status");
  var editor = null;

  async function requireAdmin() {
    var {
      data: { session },
    } = await sb.auth.getSession();
    if (!session) return false;
    return isAdminUser();
  }

  async function bootEditor() {
    loginWrap.hidden = true;
    editorWrap.hidden = false;
    var created = BrunsvikMapCore.createMap(document.getElementById("map"), {
      imageUrl: "../brunsvikmap.png",
    });

    var data = await BrunsvikMapStore.loadMapData();
    editor = BrunsvikMapEditor.create({
      mode: "admin",
      map: created.map,
      panel: document.getElementById("editor-panel"),
      statusEl: document.getElementById("editor-status"),
      roads: data.roads,
      buildings: data.buildings,
      onSuggestionsChanged: loadSuggestions,
    });
    await loadSuggestions();
  }

  async function loadSuggestions() {
    var list = document.getElementById("suggestions-list");
    try {
      var rows = await BrunsvikMapStore.listSuggestions("pending");
      if (!rows.length) {
        list.innerHTML = '<p class="muted">No pending suggestions.</p>';
        return;
      }
      list.innerHTML = "";
      rows.forEach(function (sug) {
        var card = document.createElement("div");
        card.className = "suggestion-card";
        var name = (sug.payload && sug.payload.name) || "(unnamed)";
        var when = sug.created_at ? new Date(sug.created_at).toLocaleString() : "";
        card.innerHTML =
          "<strong>" +
          name.replace(/</g, "&lt;") +
          "</strong>" +
          '<div class="meta">' +
          (sug.submitter_name || "anonymous") +
          " · " +
          when +
          (sug.submitter_note ? "<br>" + String(sug.submitter_note).replace(/</g, "&lt;") : "") +
          "</div>" +
          '<div class="sug-actions">' +
          '<button type="button" data-act="review">Review / edit</button>' +
          '<button type="button" data-act="approve">Approve as-is</button>' +
          '<button type="button" data-act="deny">Deny</button>' +
          "</div>";
        card.querySelector('[data-act="review"]').onclick = function () {
          editor.loadSuggestion(sug);
        };
        card.querySelector('[data-act="approve"]').onclick = async function () {
          try {
            await BrunsvikMapStore.approveSuggestion(sug.id, sug.payload);
            document.getElementById("editor-status").textContent = "Approved " + name;
            // refresh live data
            var fresh = await BrunsvikMapStore.loadMapData();
            location.reload();
          } catch (err) {
            document.getElementById("editor-status").textContent = err.message || String(err);
          }
        };
        card.querySelector('[data-act="deny"]').onclick = async function () {
          var note = prompt("Optional deny note:") || "";
          try {
            await BrunsvikMapStore.setSuggestionStatus(sug.id, "denied", note);
            await loadSuggestions();
          } catch (err) {
            document.getElementById("editor-status").textContent = err.message || String(err);
          }
        };
        list.appendChild(card);
      });
    } catch (err) {
      list.textContent = "Could not load suggestions: " + (err.message || err);
    }
  }

  document.getElementById("login-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    loginStatus.textContent = "Signing in…";
    var password = document.getElementById("password").value;
    var { error } = await sb.auth.signInWithPassword({ email: ADMIN_EMAIL, password: password });
    if (error) {
      loginStatus.textContent = error.message;
      return;
    }
    if (!(await requireAdmin())) {
      loginStatus.textContent = "This account is not an admin.";
      await sb.auth.signOut();
      return;
    }
    await bootEditor();
  });

  document.getElementById("logout-btn").addEventListener("click", async function () {
    await sb.auth.signOut();
    location.reload();
  });

  requireAdmin().then(function (ok) {
    if (ok) bootEditor();
  });
})();
