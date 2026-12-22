/** Supabase CRUD for Brunsvik map + suggestions. */
(function (global) {
  function client() {
    if (typeof getSupabaseClient === "function") return getSupabaseClient();
    if (typeof supabase === "undefined") throw new Error("Supabase JS is not loaded.");
    return supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }

  async function loadMapData() {
    var sb = client();
    var roadsRes = await sb.from("map_brunsvik_roads").select("id,name,prefix,color,paths").order("name");
    var bldgRes = await sb
      .from("map_brunsvik_buildings")
      .select("id,name,road_id,street_num,secondary_text,description,civshops_url,shape")
      .order("name");

    // Older DBs without civshops_url still load; links stay empty until migrated.
    if (bldgRes.error && /civshops_url/i.test(bldgRes.error.message || "")) {
      bldgRes = await sb
        .from("map_brunsvik_buildings")
        .select("id,name,road_id,street_num,secondary_text,description,shape")
        .order("name");
    }

    if (roadsRes.error || bldgRes.error) {
      return {
        source: "seed",
        error: (roadsRes.error && roadsRes.error.message) || (bldgRes.error && bldgRes.error.message),
        roads: BrunsvikMapCore.normalizeRoads(
          BrunsvikMapCore.seedAsTables(global.BRUNSVIK_SEED || { roads: {}, buildings: {} }).roads
        ),
        buildings: BrunsvikMapCore.normalizeBuildings(
          BrunsvikMapCore.seedAsTables(global.BRUNSVIK_SEED || { roads: {}, buildings: {} }).buildings
        ),
      };
    }

    var roads = roadsRes.data || [];
    var buildings = bldgRes.data || [];
    if (!roads.length && !buildings.length && global.BRUNSVIK_SEED) {
      var seeded = BrunsvikMapCore.seedAsTables(global.BRUNSVIK_SEED);
      return {
        source: "seed",
        roads: BrunsvikMapCore.normalizeRoads(seeded.roads),
        buildings: BrunsvikMapCore.normalizeBuildings(seeded.buildings),
      };
    }

    return {
      source: "supabase",
      roads: BrunsvikMapCore.normalizeRoads(roads),
      buildings: BrunsvikMapCore.normalizeBuildings(buildings),
    };
  }

  function roadRow(id, road) {
    return {
      id: id,
      name: road.name,
      prefix: road.prefix || "",
      color: road.color || "#ff3838",
      paths: road.paths || [],
      updated_at: new Date().toISOString(),
    };
  }

  function buildingRow(id, bldg) {
    return {
      id: id,
      name: bldg.name,
      road_id: bldg.roadId || null,
      street_num: bldg.streetNum == null || bldg.streetNum === "" ? null : Number(bldg.streetNum),
      secondary_text: bldg.secondaryText || null,
      description: bldg.description || null,
      civshops_url: BrunsvikMapCore.normalizeCivshopsUrl(bldg.civshopsUrl),
      shape: bldg.shape || [],
      updated_at: new Date().toISOString(),
    };
  }

  async function upsertRoad(id, road) {
    var sb = client();
    var { error } = await sb.from("map_brunsvik_roads").upsert(roadRow(id, road));
    if (error) throw error;
  }

  async function upsertBuilding(id, bldg) {
    var sb = client();
    var { error } = await sb.from("map_brunsvik_buildings").upsert(buildingRow(id, bldg));
    if (error) throw error;
  }

  async function deleteRoad(id) {
    var sb = client();
    var { error } = await sb.from("map_brunsvik_roads").delete().eq("id", id);
    if (error) throw error;
  }

  async function deleteBuilding(id) {
    var sb = client();
    var { error } = await sb.from("map_brunsvik_buildings").delete().eq("id", id);
    if (error) throw error;
  }

  async function submitSuggestion(payload) {
    var sb = client();
    var row = {
      kind: payload.kind || "building",
      payload: payload.feature,
      status: "pending",
      submitter_name: payload.submitterName || null,
      submitter_note: payload.submitterNote || null,
    };
    // No .select(): anon has INSERT but no SELECT policy (RETURNING would fail RLS).
    var { error } = await sb.from("map_brunsvik_suggestions").insert(row);
    if (error) throw error;
    return { ok: true };
  }

  async function listSuggestions(status) {
    var sb = client();
    var q = sb
      .from("map_brunsvik_suggestions")
      .select("id,kind,payload,status,submitter_name,submitter_note,created_at,reviewed_at,review_note")
      .order("created_at", { ascending: false });
    if (status) q = q.eq("status", status);
    var { data, error } = await q;
    if (error) throw error;
    return data || [];
  }

  async function setSuggestionStatus(id, status, reviewNote) {
    var sb = client();
    var {
      data: { session },
    } = await sb.auth.getSession();
    var { error } = await sb
      .from("map_brunsvik_suggestions")
      .update({
        status: status,
        reviewed_at: new Date().toISOString(),
        reviewed_by: session && session.user ? session.user.id : null,
        review_note: reviewNote || null,
      })
      .eq("id", id);
    if (error) throw error;
  }

  async function approveSuggestion(id, editedFeature) {
    var sb = client();
    var { data: sug, error } = await sb
      .from("map_brunsvik_suggestions")
      .select("id,kind,payload")
      .eq("id", id)
      .single();
    if (error) throw error;
    var feature = editedFeature || sug.payload;
    if (sug.kind === "road") {
      await upsertRoad(feature.id, feature);
    } else {
      await upsertBuilding(feature.id, feature);
    }
    await setSuggestionStatus(id, "approved", null);
  }

  global.BrunsvikMapStore = {
    loadMapData: loadMapData,
    upsertRoad: upsertRoad,
    upsertBuilding: upsertBuilding,
    deleteRoad: deleteRoad,
    deleteBuilding: deleteBuilding,
    submitSuggestion: submitSuggestion,
    listSuggestions: listSuggestions,
    setSuggestionStatus: setSuggestionStatus,
    approveSuggestion: approveSuggestion,
  };
})(window);
