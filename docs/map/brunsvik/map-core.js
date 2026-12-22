/** Shared Brunsvik map geometry + CivMC coords. */
(function (global) {
  var IMG_W = 672;
  var IMG_H = 544;
  // CivMC block coords of the NW corner (1px = 1 block).
  // Leaflet CRS.Simple + imageOverlay([[0,0],[H,W]]) puts lat=0 at image BOTTOM.
  var WORLD_ORIGIN = { x: -7664, z: 4464 };

  function leafletToWorld(latlng) {
    var px = Math.floor(latlng.lng);
    var py = Math.floor(IMG_H - latlng.lat);
    return { x: WORLD_ORIGIN.x + px, z: WORLD_ORIGIN.z + py };
  }

  function worldToLeaflet(x, z) {
    var rowFromTop = z - WORLD_ORIGIN.z;
    return L.latLng(IMG_H - rowFromTop, x - WORLD_ORIGIN.x);
  }

  function formatCoords(c) {
    return c.x + ", " + c.z;
  }

  /** Snap to integer image pixels (block corners; 1px = 1 block). */
  function snapLatLng(latlng) {
    return L.latLng(Math.round(latlng.lat), Math.round(latlng.lng));
  }

  function snapPoint(pt) {
    return [Math.round(pt[0]), Math.round(pt[1])];
  }

  function shapeCenter(shape) {
    var sy = 0;
    var sx = 0;
    for (var i = 0; i < shape.length; i++) {
      sy += shape[i][0];
      sx += shape[i][1];
    }
    return L.latLng(sy / shape.length, sx / shape.length);
  }

  function slugify(text, prefix) {
    var base = String(text || "item")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 40);
    return (prefix || "item") + "_" + (base || "untitled") + "_" + Date.now().toString(36);
  }

  function createMap(el, opts) {
    opts = opts || {};
    var map = L.map(el, {
      crs: L.CRS.Simple,
      minZoom: -1,
      maxZoom: 6,
      zoomSnap: 0.25,
      zoomControl: false,
    });
    L.control.zoom({ position: "topright" }).addTo(map);
    var bounds = [
      [0, 0],
      [IMG_H, IMG_W],
    ];
    L.imageOverlay(opts.imageUrl || "brunsvikmap.png", bounds).addTo(map);
    map.fitBounds(bounds);
    return { map: map, bounds: bounds };
  }

  function normalizeRoads(rows) {
    var out = {};
    (rows || []).forEach(function (r) {
      out[r.id] = {
        name: r.name,
        prefix: r.prefix || "",
        color: r.color || "#ff3838",
        paths: r.paths || [],
      };
    });
    return out;
  }

  function normalizeBuildings(rows) {
    var out = {};
    (rows || []).forEach(function (b) {
      out[b.id] = {
        name: b.name,
        roadId: b.road_id || null,
        streetNum: b.street_num == null ? null : b.street_num,
        secondaryText: b.secondary_text || null,
        description: b.description || null,
        civshopsUrl: normalizeCivshopsUrl(b.civshops_url || b.civshopsUrl),
        shape: b.shape || [],
      };
    });
    return out;
  }

  /** Accept http(s) URLs; empty/invalid → null. Bare hosts get https://. */
  function normalizeCivshopsUrl(raw) {
    var s = String(raw == null ? "" : raw).trim();
    if (!s) return null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^https?:\/\//i.test(s)) return null;
    if (!/^https?:\/\//i.test(s)) s = "https://" + s.replace(/^\/\//, "");
    try {
      var u = new URL(s);
      if (u.protocol !== "http:" && u.protocol !== "https:") return null;
      if (!u.hostname || u.hostname.indexOf(".") === -1) return null;
      if (u.toString().length > 500) return null;
      return u.toString();
    } catch (err) {
      return null;
    }
  }

  function seedAsTables(seed) {
    var roads = [];
    var buildings = [];
    Object.keys(seed.roads || {}).forEach(function (id) {
      var r = seed.roads[id];
      roads.push({
        id: id,
        name: r.name,
        prefix: r.prefix,
        color: r.color,
        paths: r.paths,
      });
    });
    Object.keys(seed.buildings || {}).forEach(function (id) {
      var b = seed.buildings[id];
      buildings.push({
        id: id,
        name: b.name,
        road_id: b.roadId || null,
        street_num: b.streetNum == null ? null : b.streetNum,
        secondary_text: b.secondaryText || null,
        description: b.description || null,
        civshops_url: normalizeCivshopsUrl(b.civshopsUrl),
        shape: b.shape,
      });
    });
    return { roads: roads, buildings: buildings };
  }

  global.BrunsvikMapCore = {
    IMG_W: IMG_W,
    IMG_H: IMG_H,
    WORLD_ORIGIN: WORLD_ORIGIN,
    leafletToWorld: leafletToWorld,
    worldToLeaflet: worldToLeaflet,
    formatCoords: formatCoords,
    snapLatLng: snapLatLng,
    snapPoint: snapPoint,
    shapeCenter: shapeCenter,
    slugify: slugify,
    createMap: createMap,
    normalizeRoads: normalizeRoads,
    normalizeBuildings: normalizeBuildings,
    normalizeCivshopsUrl: normalizeCivshopsUrl,
    seedAsTables: seedAsTables,
  };
})(window);
