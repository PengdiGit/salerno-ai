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
    var handlesLayer = L.layerGroup().addTo(map);

    var tool = "select"; // select | building | road
    var draftPoints = [];
    var draftLine = null;
    var selected = null; // { type, id }
    var reviewingSuggestionId = null;
    var draggingHandle = false;
    var isCoarsePointer =
      typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
    var BASE_ROAD_WEIGHT = 3;
    var BASE_ROAD_SELECTED_WEIGHT = 4;
    var BASE_ROAD_HIT_WEIGHT = isCoarsePointer ? 28 : 14;
    var roadLineLayers = [];
    var roadHitLayers = [];

    function getScaledWeight(baseWeight) {
      // Keep road thickness constant in map space across zooms.
      return baseWeight * Math.pow(2, map.getZoom());
    }

    function updateRoadWeights() {
      var lineW = getScaledWeight(BASE_ROAD_WEIGHT);
      var selW = getScaledWeight(BASE_ROAD_SELECTED_WEIGHT);
      var hitW = getScaledWeight(BASE_ROAD_HIT_WEIGHT);
      roadLineLayers.forEach(function (entry) {
        entry.layer.setStyle({ weight: entry.selected ? selW : lineW });
      });
      roadHitLayers.forEach(function (layer) {
        layer.setStyle({ weight: hitW });
      });
      refreshHandleIcons();
      if (selected && tool === "select" && canEditSelectedGeometry()) renderHandles();
    }
    var baselineBuildingIds = {};
    Object.keys(buildingsData).forEach(function (id) {
      baselineBuildingIds[id] = true;
    });
    map.doubleClickZoom.disable();

    var vertexIcon = null;
    var midIcon = null;

    function handlePixelSize(kind) {
      // Track visible road stroke so yellow squares stay readable at every zoom.
      var roadPx = getScaledWeight(BASE_ROAD_SELECTED_WEIGHT);
      var size = Math.round(roadPx + (kind === "mid" ? 2 : 6));
      var min = kind === "mid" ? 12 : 16;
      var max = kind === "mid" ? 32 : 40;
      return Math.max(min, Math.min(max, size));
    }

    function refreshHandleIcons() {
      var vs = handlePixelSize("vertex");
      var ms = handlePixelSize("mid");
      vertexIcon = L.divIcon({
        className: "leaflet-div-icon vertex-handle",
        iconSize: [vs, vs],
        iconAnchor: [vs / 2, vs / 2],
      });
      midIcon = L.divIcon({
        className: "leaflet-div-icon vertex-handle vertex-handle-mid",
        iconSize: [ms, ms],
        iconAnchor: [ms / 2, ms / 2],
      });
    }
    refreshHandleIcons();

    function canEditSelectedGeometry() {
      if (!selected) return false;
      if (mode === "admin") return true;
      if (reviewingSuggestionId) return true;
      if (selected.type === "building" && !baselineBuildingIds[selected.id]) return true;
      return false;
    }

    function clearHandles() {
      handlesLayer.clearLayers();
    }

    // Distance from click to a polyline edge in CRS.Simple (lat/lng as cartesian).
    function distToEdge(latlng, a, b) {
      var px = latlng.lng;
      var py = latlng.lat;
      var ax = a[1];
      var ay = a[0];
      var bx = b[1];
      var by = b[0];
      var dx = bx - ax;
      var dy = by - ay;
      if (dx === 0 && dy === 0) return Math.hypot(px - ax, py - ay);
      var t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    }

    /** Find nearest edge across one path, or all paths when pathIndex is null. */
    function findNearestEdge(road, clickLatLng, pathIndex) {
      var best = null;
      var bestDist = Infinity;
      if (!road || !road.paths || !clickLatLng) return null;
      var start = pathIndex == null ? 0 : pathIndex;
      var end = pathIndex == null ? road.paths.length - 1 : pathIndex;
      for (var pi = start; pi <= end; pi++) {
        var path = road.paths[pi];
        if (!path || path.length < 2) continue;
        for (var ei = 0; ei < path.length - 1; ei++) {
          var d = distToEdge(clickLatLng, path[ei], path[ei + 1]);
          if (d < bestDist) {
            bestDist = d;
            best = { pathIndex: pi, edgeIndex: ei, dist: d };
          }
        }
      }
      return best;
    }

    /**
     * Right-click deletes one *edge* (point→point), not a whole paths[] entry.
     * Most roads are a single polyline of many points — "segment" means that edge.
     * Middle edges split the path in two; end edges trim a vertex.
     * edgeIndex may be passed explicitly (e.g. from a midpoint handle).
     */
    function deleteRoadSegment(roadId, pathIndex, clickLatLng, edgeIndex) {
      var road = roadsData[roadId];
      if (!road || !road.paths || !road.paths.length) return;

      var targetPathIndex = pathIndex;
      var targetEdge = edgeIndex;

      if (targetEdge == null || targetPathIndex == null || !road.paths[targetPathIndex]) {
        var nearest =
          findNearestEdge(road, clickLatLng, targetPathIndex != null ? targetPathIndex : null) ||
          findNearestEdge(road, clickLatLng, null);
        if (!nearest) {
          setStatus("No road segment under the cursor.");
          return;
        }
        targetPathIndex = nearest.pathIndex;
        targetEdge = nearest.edgeIndex;
      }

      // Work on copies so a rejected delete doesn't mutate live data.
      var paths = road.paths.map(function (p) {
        return p.slice();
      });
      var path = paths[targetPathIndex];
      if (!path || path.length < 2) return;
      if (targetEdge < 0 || targetEdge > path.length - 2) targetEdge = 0;

      if (path.length === 2) {
        if (paths.length <= 1) {
          setStatus("That would remove the whole road — use Delete instead.");
          return;
        }
        paths.splice(targetPathIndex, 1);
      } else if (targetEdge === 0) {
        path.shift();
      } else if (targetEdge === path.length - 2) {
        path.pop();
      } else {
        var left = path.slice(0, targetEdge + 1);
        var right = path.slice(targetEdge + 1);
        paths.splice(targetPathIndex, 1, left, right);
      }

      paths = paths.filter(function (p) {
        return p && p.length >= 2;
      });
      if (!paths.length) {
        setStatus("That would remove the whole road — use Delete instead.");
        return;
      }

      road.paths = paths;
      if (selected && selected.type === "road" && selected.id === roadId) {
        redrawLayers();
        renderHandles();
        renderForm();
      } else {
        selectFeature("road", roadId);
      }
      setStatus("Segment deleted — save to persist.");
    }

    function updatePointCountHint() {
      var el = panel.querySelector("#ed-point-count");
      if (!el || !selected) return;
      if (selected.type === "building") {
        var b = buildingsData[selected.id];
        el.textContent = b ? String((b.shape || []).length) : "0";
      } else if (selected.type === "road") {
        var r = roadsData[selected.id];
        var n = 0;
        ((r && r.paths) || []).forEach(function (p) {
          n += p.length;
        });
        el.textContent = String(n);
      }
    }

    function renderHandles() {
      clearHandles();
      if (!selected || tool !== "select" || !canEditSelectedGeometry()) return;

      function addVertex(latlng, onDrag, onDelete, onContextMenu, snapOnEnd) {
        var marker = L.marker(latlng, {
          icon: vertexIcon,
          draggable: true,
          keyboard: false,
          zIndexOffset: 1000,
        }).addTo(handlesLayer);
        marker.on("dragstart", function () {
          draggingHandle = true;
          map.dragging.disable();
        });
        marker.on("drag", function (e) {
          onDrag(e.target.getLatLng(), false);
        });
        marker.on("dragend", function (e) {
          var ll = e.target.getLatLng();
          if (snapOnEnd) {
            ll = BrunsvikMapCore.snapLatLng(ll);
            marker.setLatLng(ll);
          }
          onDrag(ll, true);
          draggingHandle = false;
          map.dragging.enable();
          renderHandles();
          updatePointCountHint();
          setStatus(snapOnEnd ? "Snapped to block corner — save to persist." : "Shape updated — save to persist.");
        });
        marker.on("dblclick", function (e) {
          L.DomEvent.stopPropagation(e);
          L.DomEvent.preventDefault(e);
          if (onDelete) onDelete();
        });
        marker.on("click", function (e) {
          L.DomEvent.stopPropagation(e);
        });
        marker.on("contextmenu", function (e) {
          L.DomEvent.preventDefault(e);
          L.DomEvent.stopPropagation(e);
          if (onContextMenu) onContextMenu(e.latlng || marker.getLatLng());
        });
        return marker;
      }

      function addMidpoint(a, b, ring, insertAt, onContextMenu, snapOnEnd) {
        var mid = L.latLng((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        if (snapOnEnd) mid = BrunsvikMapCore.snapLatLng(mid);
        var marker = L.marker(mid, {
          icon: midIcon,
          draggable: true,
          keyboard: false,
          zIndexOffset: 900,
        }).addTo(handlesLayer);
        var liveIndex = null;
        var suppressClick = false;

        function ensureInserted(ll) {
          if (snapOnEnd) ll = BrunsvikMapCore.snapLatLng(ll);
          if (liveIndex != null) {
            ring[liveIndex] = [ll.lat, ll.lng];
            return;
          }
          liveIndex = insertAt;
          ring.splice(liveIndex, 0, [ll.lat, ll.lng]);
        }

        marker.on("dragstart", function () {
          draggingHandle = true;
          suppressClick = true;
          map.dragging.disable();
          ensureInserted(marker.getLatLng());
          // During drag don't snap yet — free move until release
          if (liveIndex != null) {
            var free = marker.getLatLng();
            ring[liveIndex] = [free.lat, free.lng];
          }
          redrawLayers();
        });
        marker.on("drag", function (e) {
          var free = e.target.getLatLng();
          if (liveIndex == null) {
            liveIndex = insertAt;
            ring.splice(liveIndex, 0, [free.lat, free.lng]);
          } else {
            ring[liveIndex] = [free.lat, free.lng];
          }
          redrawLayers();
        });
        marker.on("dragend", function (e) {
          var ll = e.target.getLatLng();
          if (snapOnEnd) {
            ll = BrunsvikMapCore.snapLatLng(ll);
            marker.setLatLng(ll);
          }
          if (liveIndex == null) {
            liveIndex = insertAt;
            ring.splice(liveIndex, 0, [ll.lat, ll.lng]);
          } else {
            ring[liveIndex] = [ll.lat, ll.lng];
          }
          draggingHandle = false;
          map.dragging.enable();
          renderHandles();
          updatePointCountHint();
          setStatus(snapOnEnd ? "Snapped to block corner — save to persist." : "Point added — save to persist.");
          setTimeout(function () {
            suppressClick = false;
          }, 0);
        });
        marker.on("click", function (e) {
          L.DomEvent.stopPropagation(e);
          if (suppressClick || liveIndex != null) return;
          var pt = snapOnEnd ? BrunsvikMapCore.snapLatLng(mid) : mid;
          ring.splice(insertAt, 0, [pt.lat, pt.lng]);
          redrawLayers();
          renderHandles();
          updatePointCountHint();
          setStatus("Point added — drag yellow handles to reshape. Save to persist.");
        });
        marker.on("contextmenu", function (e) {
          L.DomEvent.preventDefault(e);
          L.DomEvent.stopPropagation(e);
          if (onContextMenu) onContextMenu(mid);
        });
      }

      if (selected.type === "building") {
        var bldg = buildingsData[selected.id];
        if (!bldg || !bldg.shape || bldg.shape.length < 1) return;
        var shape = bldg.shape;
        shape.forEach(function (pt, i) {
          addVertex(
            L.latLng(pt[0], pt[1]),
            function (ll) {
              shape[i] = [ll.lat, ll.lng];
              redrawLayers();
            },
            function () {
              if (shape.length <= 3) {
                setStatus("Buildings need at least 3 points.");
                return;
              }
              shape.splice(i, 1);
              redrawLayers();
              renderHandles();
              updatePointCountHint();
              setStatus("Point removed — save to persist.");
            },
            null,
            true // snap to block corners on release
          );
        });
        for (var mi = 0; mi < shape.length; mi++) {
          (function (idx) {
            addMidpoint(shape[idx], shape[(idx + 1) % shape.length], shape, idx + 1, null, true);
          })(mi);
        }
      } else if (selected.type === "road") {
        var road = roadsData[selected.id];
        if (!road || !road.paths) return;
        var roadId = selected.id;
        road.paths.forEach(function (path, pathIndex) {
          function edgeDelete(ll, edgeIndex) {
            if (!allowRoads) return;
            deleteRoadSegment(roadId, pathIndex, ll, edgeIndex);
          }
          path.forEach(function (pt, i) {
            addVertex(
              L.latLng(pt[0], pt[1]),
              function (ll) {
                path[i] = [ll.lat, ll.lng];
                redrawLayers();
              },
              function () {
                if (path.length <= 2) {
                  setStatus("Road paths need at least 2 points.");
                  return;
                }
                path.splice(i, 1);
                redrawLayers();
                renderHandles();
                updatePointCountHint();
                setStatus("Point removed — save to persist.");
              },
              function (ll) {
                // Vertex sits on two edges — delete the nearer one.
                edgeDelete(ll);
              }
            );
          });
          for (var rj = 0; rj < path.length - 1; rj++) {
            (function (idx) {
              addMidpoint(path[idx], path[idx + 1], path, idx + 1, function (ll) {
                edgeDelete(ll, idx);
              });
            })(rj);
          }
        });
      }
    }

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
      roadLineLayers = [];
      roadHitLayers = [];
      var lineW = getScaledWeight(BASE_ROAD_WEIGHT);
      var selW = getScaledWeight(BASE_ROAD_SELECTED_WEIGHT);
      var hitW = getScaledWeight(BASE_ROAD_HIT_WEIGHT);
      Object.keys(roadsData).forEach(function (id) {
        var road = roadsData[id];
        var roadSelected = selected && selected.type === "road" && selected.id === id;
        (road.paths || []).forEach(function (path, pathIndex) {
          var line = L.polyline(path, {
            color: road.color,
            weight: roadSelected ? selW : lineW,
            opacity: roadSelected ? 1 : 0.75,
            interactive: false,
          }).addTo(roadsLayer);
          roadLineLayers.push({ layer: line, selected: roadSelected });

          // Wider invisible hit target (extra-wide on phones)
          var hit = L.polyline(path, {
            stroke: true,
            weight: hitW,
            opacity: 0,
            interactive: tool === "select",
          }).addTo(roadsLayer);
          roadHitLayers.push(hit);
          hit.on("click", function (e) {
            if (tool !== "select") return;
            L.DomEvent.stopPropagation(e);
            selectFeature("road", id);
          });
          hit.on("contextmenu", function (e) {
            if (tool !== "select") return;
            L.DomEvent.preventDefault(e);
            L.DomEvent.stopPropagation(e);
            if (!allowRoads) return;
            deleteRoadSegment(id, pathIndex, e.latlng);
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
            var s = BrunsvikMapCore.snapLatLng(ll);
            return [s.lat, s.lng];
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
          var s = BrunsvikMapCore.snapLatLng(ll);
          return [s.lat, s.lng];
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
      if (tool !== "select") clearHandles();
      panel.querySelectorAll("[data-tool]").forEach(function (btn) {
        btn.classList.toggle("active", btn.getAttribute("data-tool") === tool);
      });
      map.getContainer().style.cursor = tool === "select" ? "" : "crosshair";
      redrawLayers();
      if (tool === "select" && selected) renderHandles();
      setStatus(
        tool === "building"
          ? "Click to place outline vertices. Enter or double-click to finish. Esc cancels."
          : tool === "road"
            ? "Click to place path points. Enter or double-click to finish. Esc cancels."
            : selected && canEditSelectedGeometry()
              ? "Drag yellow handles to reshape. Hollow midpoints add points. Double-click a handle to delete."
              : "Select a feature on the map, or start drawing."
      );
    }

    function selectFeature(type, id) {
      selected = { type: type, id: id };
      redrawLayers();
      renderForm();
      renderHandles();
      if (type === "road" && canEditSelectedGeometry()) {
        setStatus("Drag handles to reshape. Right-click a road edge to delete that segment.");
      } else if (canEditSelectedGeometry()) {
        setStatus("Drag yellow handles to reshape. Hollow midpoints add points. Double-click a handle to delete.");
      }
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
        html +=
          '<label>Street (address)<select id="ed-road">' + roadOptionsHtml(b.roadId) + "</select></label>";
        html +=
          '<label>Street # (for SABR postcode)<input id="ed-num" type="number" min="1" step="1" value="' +
          esc(b.streetNum == null ? "" : b.streetNum) +
          '" placeholder="e.g. 3"></label>';
        html +=
          '<label>Secondary note<input id="ed-secondary" value="' +
          esc(b.secondaryText || "") +
          '" maxlength="200"></label>';
        if (canEditSelectedGeometry()) {
          html +=
            '<p class="muted">Outline points: <span id="ed-point-count">' +
            (b.shape || []).length +
            "</span>. Drag yellow handles to reshape; hollow dots add points; double-click a handle to delete. Re-draw replaces the whole outline.</p>";
        } else {
          html += '<p class="muted">Outline points: ' + (b.shape || []).length + ".</p>";
        }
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
          clearHandles();
          panel.innerHTML = html + '<p class="muted">Missing road.</p>';
          wireTools();
          return;
        }
        var roadPointCount = 0;
        (r.paths || []).forEach(function (p) {
          roadPointCount += p.length;
        });
        html += "<h3>Road</h3>";
        html += '<label>Name<input id="ed-name" value="' + esc(r.name) + '" maxlength="120"></label>';
        html += '<label>Prefix (postcode)<input id="ed-prefix" value="' + esc(r.prefix || "") + '" maxlength="8"></label>';
        html += '<label>Color<input id="ed-color" type="color" value="' + esc(r.color || "#ff3838") + '"></label>';
        html +=
          '<p class="muted">Path points: <span id="ed-point-count">' +
          roadPointCount +
          "</span> across " +
          (r.paths || []).length +
          " path(s). Drag handles to reshape; right-click an edge to delete that segment; hollow dots add points.</p>";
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
              if (b.roadId && (b.streetNum == null || b.streetNum === "")) {
                setStatus("Saved — add a Street # to show the SABR postcode on the public map.");
              } else if (!b.roadId) {
                setStatus("Saved — pick a Street (and #) so address/postcode show on the public map.");
              } else {
                setStatus("Saved building.");
              }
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
            clearHandles();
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
            renderHandles();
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
            clearHandles();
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

    map.on("zoomend", updateRoadWeights);

    map.on("contextmenu", function (e) {
      // Keep the native menu off the editor canvas (segment delete uses layer handlers).
      L.DomEvent.preventDefault(e);
    });

    map.on("click", function (e) {
      if (tool === "select") {
        if (draggingHandle) return;
        selected = null;
        reviewingSuggestionId = null;
        clearHandles();
        redrawLayers();
        renderForm();
        return;
      }
      draftPoints.push(tool === "building" ? BrunsvikMapCore.snapLatLng(e.latlng) : e.latlng);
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
