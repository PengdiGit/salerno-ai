/**
 * Interactive Brunsvik map editor.
 * mode: "admin" (full CRUD) | "suggest" (buildings only → suggestion queue)
 */
(function (global) {
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function create(options) {
    var mode = options.mode || "admin";
    var map = options.map;
    var panel = options.panel;
    var statusEl = options.statusEl;
    var roadsData = options.roads || {};
    var buildingsData = options.buildings || {};
    var allowRoads = mode === "admin";

    var roadsLayer = L.layerGroup().addTo(map);
    var buildingsLayer = L.layerGroup().addTo(map);
    var draftLayer = L.layerGroup().addTo(map);
    var previewLayer = L.layerGroup().addTo(map);

    var tool = "select"; // select | building | road
    var draftPoints = [];
    var draftLine = null;
    var selected = null; // { type, id }
    var reviewingSuggestionId = null;
    var baselineBuildingIds = {};
    Object.keys(buildingsData).forEach(function (id) {
      baselineBuildingIds[id] = true;
    });
    map.doubleClickZoom.disable();

    function setStatus(msg) {
      if (statusEl) statusEl.textContent = msg || "";
      if (options.onStatus) options.onStatus(msg || "");
    }

    function roadOptionsHtml(selectedId) {
      var html = '<option value="">— none —</option>';
      Object.keys(roadsData)
        .sort(function (a, b) {
          return roadsData[a].name.localeCompare(roadsData[b].name);
        })
        .forEach(function (id) {
          html +=
            '<option value="' +
            esc(id) +
            '"' +
            (id === selectedId ? " selected" : "") +
            ">" +
            esc(roadsData[id].name) +
            "</option>";
        });
      return html;
    }

    function redrawLayers() {
      roadsLayer.clearLayers();
      buildingsLayer.clearLayers();
      Object.keys(roadsData).forEach(function (id) {
        var road = roadsData[id];
        (road.paths || []).forEach(function (path) {
          var line = L.polyline(path, {
            color: road.color,
            weight: 3,
            opacity: selected && selected.type === "road" && selected.id === id ? 1 : 0.75,
            interactive: tool === "select",
          }).addTo(roadsLayer);
          line.on("click", function (e) {
            if (tool !== "select") return;
            L.DomEvent.stopPropagation(e);
            selectFeature("road", id);
          });
        });
      });
      Object.keys(buildingsData).forEach(function (id) {
        var b = buildingsData[id];
        var isSel = selected && selected.type === "building" && selected.id === id;
        var poly = L.polygon(b.shape, {
          color: isSel ? "#ffe66d" : "#5a6ad0",
          weight: isSel ? 3 : 1,
          fillOpacity: isSel ? 0.45 : 0.2,
          interactive: tool === "select",
        }).addTo(buildingsLayer);
        poly.on("click", function (e) {
          if (tool !== "select") return;
          L.DomEvent.stopPropagation(e);
          selectFeature("building", id);
        });
      });
    }

    function clearDraft() {
      draftPoints = [];
      draftLayer.clearLayers();
      draftLine = null;
    }

    function renderDraft() {
      draftLayer.clearLayers();
      if (!draftPoints.length) return;
      draftPoints.forEach(function (p) {
        L.circleMarker(p, { radius: 4, color: "#fff", fillColor: "#5a6ad0", fillOpacity: 1 }).addTo(draftLayer);
      });
      if (tool === "road") {
        draftLine = L.polyline(draftPoints, { color: "#ffe66d", weight: 3, dashArray: "4 4" }).addTo(draftLayer);
      } else if (tool === "building" && draftPoints.length >= 2) {
        draftLine = L.polygon(draftPoints, {
          color: "#ffe66d",
          weight: 2,
          fillOpacity: 0.25,
          dashArray: "4 4",
        }).addTo(draftLayer);
      }
    }

    var pendingReplace = null;

    function finishDraft() {
      if (pendingReplace && tool === pendingReplace.type) {
        if (tool === "building" && draftPoints.length >= 3) {
          var repShape = draftPoints.map(function (ll) {
            return [ll.lat, ll.lng];
          });
          if (buildingsData[pendingReplace.id]) buildingsData[pendingReplace.id].shape = repShape;
          clearDraft();
          setTool("select");
          selectFeature("building", pendingReplace.id);
          pendingReplace = null;
          setStatus("Outline updated — save to persist.");
          return;
        }
        if (tool === "road" && draftPoints.length >= 2) {
          var repPath = draftPoints.map(function (ll) {
            return [ll.lat, ll.lng];
          });
          if (roadsData[pendingReplace.id]) roadsData[pendingReplace.id].paths = [repPath];
          clearDraft();
          setTool("select");
          selectFeature("road", pendingReplace.id);
          pendingReplace = null;
          setStatus("Path updated — save to persist.");
          return;
        }
      }
      pendingReplace = null;

      if (tool === "building") {
        if (draftPoints.length < 3) {
          setStatus("Need at least 3 points for a building outline.");
          return;
        }
        var shape = draftPoints.map(function (ll) {
          return [ll.lat, ll.lng];
        });
        var id = BrunsvikMapCore.slugify("building", "bldg");
        buildingsData[id] = {
          name: "New building",
          roadId: null,
          streetNum: null,
          secondaryText: null,
          description: null,
          shape: shape,
        };
        clearDraft();
        setTool("select");
        selectFeature("building", id);
        setStatus("Outlined building — fill in details and save.");
        return;
      }
      if (tool === "road") {
        if (draftPoints.length < 2) {
          setStatus("Need at least 2 points for a road.");
          return;
        }
        var path = draftPoints.map(function (ll) {
          return [ll.lat, ll.lng];
        });
        var rid = BrunsvikMapCore.slugify("road", "road");
        roadsData[rid] = {
          name: "New road",
          prefix: "XX",
          color: "#" + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, "0"),
          paths: [path],
        };
        clearDraft();
        setTool("select");
        selectFeature("road", rid);
        setStatus("Drew road — edit name/color/prefix and save.");
      }
    }

    function setTool(next) {
      tool = next;
      clearDraft();
      panel.querySelectorAll("[data-tool]").forEach(function (btn) {
        btn.classList.toggle("active", btn.getAttribute("data-tool") === tool);
      });
      map.getContainer().style.cursor = tool === "select" ? "" : "crosshair";
      redrawLayers();
      setStatus(
        tool === "building"
          ? "Click to place outline vertices. Enter or double-click to finish. Esc cancels."
          : tool === "road"
            ? "Click to place path points. Enter or double-click to finish. Esc cancels."
            : "Select a feature on the map, or start drawing."
      );
    }

    function selectFeature(type, id) {
      selected = { type: type, id: id };
      reviewingSuggestionId = reviewingSuggestionId; // keep if reviewing
      redrawLayers();
      renderForm();
    }

    function renderForm() {
      var html = "";
      html += '<div class="editor-tools">';
      html += '<button type="button" data-tool="select" class="tool-btn">Select</button>';
      html += '<button type="button" data-tool="building" class="tool-btn">Draw building</button>';
      if (allowRoads) html += '<button type="button" data-tool="road" class="tool-btn">Draw road</button>';
      html += "</div>";

      if (!selected) {
        html += '<p class="muted">No feature selected.</p>';
        panel.innerHTML = html;
        wireTools();
        return;
      }

      if (selected.type === "building") {
        var b = buildingsData[selected.id];
        if (!b) {
          selected = null;
          panel.innerHTML = html + '<p class="muted">Missing building.</p>';
          wireTools();
          return;
        }
        html += '<h3>Building</h3>';
        html += '<label>Name<input id="ed-name" value="' + esc(b.name) + '" maxlength="120"></label>';
        html += '<label>Description<textarea id="ed-desc" maxlength="2000">' + esc(b.description || "") + "</textarea></label>";
        html += '<label>Street<select id="ed-road">' + roadOptionsHtml(b.roadId) + "</select></label>";
        html +=
          '<label>Street # <input id="ed-num" type="number" min="1" step="1" value="' +
          esc(b.streetNum == null ? "" : b.streetNum) +
          '"></label>';
        html +=
          '<label>Secondary note<input id="ed-secondary" value="' +
          esc(b.secondaryText || "") +
          '" maxlength="200"></label>';
        html += '<p class="muted">Outline points: ' + (b.shape || []).length + ". Re-draw to replace shape.</p>";
        html += '<div class="editor-actions">';
        if (mode === "suggest") {
          if (baselineBuildingIds[selected.id]) {
            html += '<p class="muted">This building is already on the map. Draw a new outline to suggest an addition.</p>';
          } else {
            html += '<label>Your name (optional)<input id="ed-submitter" maxlength="80"></label>';
            html += '<label>Note to admins<textarea id="ed-note" maxlength="500"></textarea></label>';
            html += '<button type="button" class="btn" id="ed-submit">Submit suggestion</button>';
            html += '<button type="button" class="ghost" id="ed-redraw">Re-draw outline</button>';
          }
        } else {
          html += '<button type="button" class="btn" id="ed-save">Save building</button>';
          html += '<button type="button" class="ghost danger" id="ed-delete">Delete</button>';
          if (reviewingSuggestionId) {
            html += '<button type="button" class="btn" id="ed-approve">Approve with these edits</button>';
            html += '<button type="button" class="ghost" id="ed-deny">Deny suggestion</button>';
          }
          html += '<button type="button" class="ghost" id="ed-redraw">Re-draw outline</button>';
        }
        html += "</div>";
      } else if (selected.type === "road" && allowRoads) {
        var r = roadsData[selected.id];
        if (!r) {
          selected = null;
          panel.innerHTML = html + '<p class="muted">Missing road.</p>';
          wireTools();
          return;
        }
        html += "<h3>Road</h3>";
        html += '<label>Name<input id="ed-name" value="' + esc(r.name) + '" maxlength="120"></label>';
        html += '<label>Prefix (postcode)<input id="ed-prefix" value="' + esc(r.prefix || "") + '" maxlength="8"></label>';
        html += '<label>Color<input id="ed-color" type="color" value="' + esc(r.color || "#ff3838") + '"></label>';
        html += '<p class="muted">Path segments: ' + (r.paths || []).length + ". Re-draw replaces the path.</p>";
        html += '<div class="editor-actions">';
        html += '<button type="button" class="btn" id="ed-save">Save road</button>';
        html += '<button type="button" class="ghost danger" id="ed-delete">Delete</button>';
        html += '<button type="button" class="ghost" id="ed-redraw">Re-draw path</button>';
        html += "</div>";
      }

      panel.innerHTML = html;
      wireTools();
      wireForm();
    }

    function readBuildingFromForm(id) {
      var existing = buildingsData[id] || { shape: [] };
      return {
        name: (panel.querySelector("#ed-name") || {}).value || "Untitled",
        description: ((panel.querySelector("#ed-desc") || {}).value || "").trim() || null,
        roadId: ((panel.querySelector("#ed-road") || {}).value || "") || null,
        streetNum: (function () {
          var v = (panel.querySelector("#ed-num") || {}).value;
          return v === "" || v == null ? null : Number(v);
        })(),
        secondaryText: ((panel.querySelector("#ed-secondary") || {}).value || "").trim() || null,
        shape: existing.shape,
      };
    }

    function readRoadFromForm(id) {
      var existing = roadsData[id] || { paths: [] };
      return {
        name: (panel.querySelector("#ed-name") || {}).value || "Untitled",
        prefix: ((panel.querySelector("#ed-prefix") || {}).value || "").trim().toUpperCase(),
        color: (panel.querySelector("#ed-color") || {}).value || "#ff3838",
        paths: existing.paths,
      };
    }

    function wireTools() {
      panel.querySelectorAll("[data-tool]").forEach(function (btn) {
        btn.classList.toggle("active", btn.getAttribute("data-tool") === tool);
        btn.onclick = function () {
          setTool(btn.getAttribute("data-tool"));
        };
      });
    }

    function wireForm() {
      var saveBtn = panel.querySelector("#ed-save");
      var delBtn = panel.querySelector("#ed-delete");
      var redrawBtn = panel.querySelector("#ed-redraw");
      var submitBtn = panel.querySelector("#ed-submit");
      var approveBtn = panel.querySelector("#ed-approve");
      var denyBtn = panel.querySelector("#ed-deny");

      if (redrawBtn) {
        redrawBtn.onclick = function () {
          if (!selected) return;
          pendingReplace = { type: selected.type, id: selected.id };
          setTool(selected.type === "road" ? "road" : "building");
          setStatus("Re-drawing — finish to replace geometry.");
        };
      }

      if (saveBtn) {
        saveBtn.onclick = async function () {
          if (!selected) return;
          try {
            if (selected.type === "building") {
              var b = readBuildingFromForm(selected.id);
              buildingsData[selected.id] = b;
              await BrunsvikMapStore.upsertBuilding(selected.id, b);
              setStatus("Saved building.");
            } else {
              var road = readRoadFromForm(selected.id);
              roadsData[selected.id] = road;
              await BrunsvikMapStore.upsertRoad(selected.id, road);
              setStatus("Saved road.");
            }
            redrawLayers();
            renderForm();
          } catch (err) {
            setStatus("Save failed: " + (err.message || err));
          }
        };
      }

      if (delBtn) {
        delBtn.onclick = async function () {
          if (!selected) return;
          if (!confirm("Delete this " + selected.type + "?")) return;
          try {
            if (selected.type === "building") {
              await BrunsvikMapStore.deleteBuilding(selected.id);
              delete buildingsData[selected.id];
            } else {
              await BrunsvikMapStore.deleteRoad(selected.id);
              delete roadsData[selected.id];
            }
            selected = null;
            reviewingSuggestionId = null;
            redrawLayers();
            renderForm();
            setStatus("Deleted.");
          } catch (err) {
            setStatus("Delete failed: " + (err.message || err));
          }
        };
      }

      if (submitBtn) {
        submitBtn.onclick = async function () {
          if (!selected || selected.type !== "building") return;
          var feature = readBuildingFromForm(selected.id);
          feature.id = selected.id;
          try {
            await BrunsvikMapStore.submitSuggestion({
              kind: "building",
              feature: feature,
              submitterName: ((panel.querySelector("#ed-submitter") || {}).value || "").trim(),
              submitterNote: ((panel.querySelector("#ed-note") || {}).value || "").trim(),
            });
            delete buildingsData[selected.id];
            selected = null;
            redrawLayers();
            renderForm();
            setStatus("Suggestion submitted — an admin will review it.");
          } catch (err) {
            setStatus("Submit failed: " + (err.message || err));
          }
        };
      }

      if (approveBtn) {
        approveBtn.onclick = async function () {
          if (!reviewingSuggestionId || !selected) return;
          try {
            var feature =
              selected.type === "building" ? readBuildingFromForm(selected.id) : readRoadFromForm(selected.id);
            feature.id = selected.id;
            await BrunsvikMapStore.approveSuggestion(reviewingSuggestionId, feature);
            if (selected.type === "building") buildingsData[selected.id] = feature;
            else roadsData[selected.id] = feature;
            reviewingSuggestionId = null;
            redrawLayers();
            renderForm();
            setStatus("Suggestion approved.");
            if (options.onSuggestionsChanged) options.onSuggestionsChanged();
          } catch (err) {
            setStatus("Approve failed: " + (err.message || err));
          }
        };
      }

      if (denyBtn) {
        denyBtn.onclick = async function () {
          if (!reviewingSuggestionId) return;
          var note = prompt("Optional deny note:") || "";
          try {
            await BrunsvikMapStore.setSuggestionStatus(reviewingSuggestionId, "denied", note);
            if (selected && selected.type === "building" && !baselineBuildingIds[selected.id]) {
              delete buildingsData[selected.id];
            }
            reviewingSuggestionId = null;
            selected = null;
            redrawLayers();
            renderForm();
            setStatus("Suggestion denied.");
            if (options.onSuggestionsChanged) options.onSuggestionsChanged();
          } catch (err) {
            setStatus("Deny failed: " + (err.message || err));
          }
        };
      }
    }

    map.on("click", function (e) {
      if (tool === "select") {
        selected = null;
        reviewingSuggestionId = null;
        redrawLayers();
        renderForm();
        return;
      }
      draftPoints.push(e.latlng);
      renderDraft();
    });

    map.on("dblclick", function (e) {
      if (tool === "select") return;
      L.DomEvent.preventDefault(e);
      finishDraft();
    });

    document.addEventListener("keydown", function (e) {
      if (!panel.isConnected) return;
      if (e.key === "Escape") {
        clearDraft();
        pendingReplace = null;
        setTool("select");
      } else if (e.key === "Enter" && tool !== "select" && draftPoints.length) {
        e.preventDefault();
        finishDraft();
      }
    });

    function loadSuggestion(sug) {
      reviewingSuggestionId = sug.id;
      previewLayer.clearLayers();
      var feature = sug.payload || {};
      var id = feature.id || BrunsvikMapCore.slugify(sug.kind, sug.kind === "road" ? "road" : "bldg");
      feature.id = id;
      if (sug.kind === "road") {
        roadsData[id] = {
          name: feature.name || "Suggested road",
          prefix: feature.prefix || "",
          color: feature.color || "#ff3838",
          paths: feature.paths || [],
        };
        selectFeature("road", id);
      } else {
        buildingsData[id] = {
          name: feature.name || "Suggested building",
          roadId: feature.roadId || null,
          streetNum: feature.streetNum == null ? null : feature.streetNum,
          secondaryText: feature.secondaryText || null,
          description: feature.description || null,
          shape: feature.shape || [],
        };
        selectFeature("building", id);
        if (feature.shape && feature.shape.length) {
          map.panTo(BrunsvikMapCore.shapeCenter(feature.shape));
        }
      }
      setStatus("Reviewing suggestion from " + (sug.submitter_name || "anonymous"));
    }

    function getData() {
      return { roads: roadsData, buildings: buildingsData };
    }

    redrawLayers();
    renderForm();
    setTool("select");

    return {
      setTool: setTool,
      loadSuggestion: loadSuggestion,
      getData: getData,
      redraw: redrawLayers,
      selectFeature: selectFeature,
    };
  }

  global.BrunsvikMapEditor = { create: create };
})(window);
