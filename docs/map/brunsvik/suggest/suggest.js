(async function () {
  var created = BrunsvikMapCore.createMap(document.getElementById("map"), {
    imageUrl: "../brunsvikmap.png",
  });

  var data = await BrunsvikMapStore.loadMapData();
  // Suggest mode: show live map as context, but new buildings stay local until submitted.
  BrunsvikMapEditor.create({
    mode: "suggest",
    map: created.map,
    panel: document.getElementById("editor-panel"),
    statusEl: document.getElementById("editor-status"),
    roads: data.roads,
    buildings: Object.assign({}, data.buildings),
  });
})();
