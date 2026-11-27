const layer = "https://services1.arcgis.com/ZIL9uO234SBBPGL7/arcgis/rest/services/survey123_06dfef0bd29c408eb2b32c5f2c8d7439_results/FeatureServer/0";
const colors = {
  Red: "#cf453b", Orange: "#e88743", Yellow: "#ead052", Green: "#648653",
  Blue: "#5682ad", Purple: "#996fa5", Pink: "#e896ac", Black: "#303330",
  White: "#fdfdfa", Brown: "#916647", Gray: "#a1a5a1", Beige: "#dac9a6",
  Teal: "#39877f", Gold: "#bf9636", Other: "#8a9189"
};
const all = "All colors";
const $ = id => document.getElementById(id);
const markers = new Map();
let observations = [];
let selected = all;
let map;
let pins;
let photosFailed = false;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function swatch(color) {
  const node = element("span", undefined, "swatch");
  node.style.setProperty("--tone", colors[color] || "conic-gradient(#da5b42,#edb941,#3f7861,#487eac,#da5b42)");
  return node;
}

function buildFilters() {
  for (const color of [all, ...Object.keys(colors)]) {
    const button = element("button", undefined, "choice");
    button.append(swatch(color), color);
    button.setAttribute("aria-pressed", String(color === selected));
    button.addEventListener("click", () => {
      selected = color;
      for (const item of $("filters").children) {
        item.setAttribute("aria-pressed", String(item === button));
      }
      render();
    });
    $("filters").append(button);
  }
}

function initializeMap() {
  if (!window.L) {
    $("map").hidden = true;
    $("fit").disabled = true;
    $("map-warning").hidden = false;
    $("map-warning").textContent = "The map could not load. You can still filter the field photos below.";
    return;
  }
  map = L.map("map", {scrollWheelZoom: false}).setView([34.045, -118.36], 10);
  L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
  }).addTo(map);
  pins = L.layerGroup().addTo(map);
}

async function query(operation, parameters) {
  const response = await fetch(layer + "/" + operation + "?" + new URLSearchParams({...parameters, f: "json"}));
  if (!response.ok) throw new Error("Unable to reach ArcGIS");
  const data = await response.json();
  if (data.error) throw new Error(data.error.message);
  return data;
}

async function readObservations() {
  const {objectIds} = await query("query", {where: "1=1", returnIdsOnly: true});
  const ids = objectIds || [];
  const records = [];
  photosFailed = false;
  for (let index = 0; index < ids.length; index += 100) {
    const objectIds = ids.slice(index, index + 100).join(",");
    const [data, attachments] = await Promise.all([
      query("query", {objectIds, outFields: "objectid,main_color,color_source,notes_optional,specific_color_hex_optional,untitled_question_5", outSR: 4326, returnGeometry: true}),
      query("queryAttachments", {objectIds}).catch(() => {
        photosFailed = true;
        return {attachmentGroups: []};
      })
    ]);
    const images = new Map();
    for (const group of attachments.attachmentGroups || []) {
      const image = group.attachmentInfos.find(info => info.contentType?.startsWith("image/"));
      if (image) images.set(group.parentObjectId, layer + "/" + group.parentObjectId + "/attachments/" + image.id);
    }
    for (const {attributes: a, geometry: g} of data.features) {
      const color = Object.keys(colors).find(name => name.toLowerCase() === String(a.main_color).trim().toLowerCase()) || "Other";
      records.push({id: a.objectid, color, source: a.color_source || "Other",
        note: a.notes_optional, shade: a.specific_color_hex_optional, date: a.untitled_question_5,
        position: Number.isFinite(g?.x) && Number.isFinite(g?.y) ? [g.y, g.x] : null,
        photo: images.get(a.objectid)});
    }
  }
  return records.sort((a,b) => b.id - a.id);
}

function visibleRecords() {
  return observations.filter(record => selected === all || selected === record.color);
}

function fit(records) {
  const positions = records.map(record => record.position).filter(Boolean);
  if (map && positions.length) map.fitBounds(positions, {padding: [38,38], maxZoom: 15});
}

function photo(record) {
  const img = element("img");
  img.src = record.photo;
  img.loading = "lazy";
  img.alt = record.color + " observation · " + record.source;
  img.addEventListener("error", () => img.replaceWith(element("span", "Photo unavailable")));
  return img;
}

function popup(records) {
  const box = element("div", undefined, "pop");
  for (const record of records) {
    const article = element("article");
    if (record.photo) {
      const link = element("a");
      link.href = record.photo;
      link.target = "_blank";
      link.rel = "noopener";
      link.append(photo(record));
      article.append(link);
    }
    article.append(element("strong", record.color + " · " + record.source));
    if (record.shade) article.append(element("small", record.shade));
    if (record.note) article.append(element("small", record.note));
    if (record.date) article.append(element("small", new Date(record.date).toLocaleDateString("en-US", {timeZone:"America/Los_Angeles",dateStyle:"medium"})));
    box.append(article);
  }
  return box;
}

function drawPins(records) {
  if (!map) return;
  pins.clearLayers();
  markers.clear();
  const groups = new Map();
  for (const record of records.filter(item => item.position)) {
    const key = record.position.map(value => value.toFixed(5)).join(",");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }
  for (const group of groups.values()) {
    const pin = element("span", undefined, "pin");
    const tones = group.map(item => colors[item.color]);
    pin.style.setProperty("--tone", tones.length === 1 ? tones[0] : "conic-gradient(" + tones.map((tone,i) => tone+" "+i*100/tones.length+"% "+(i+1)*100/tones.length+"%").join(",") + ")");
    if (group.length > 1) pin.append(element("b", String(group.length)));
    const label = group.map(item => item.color + " · " + item.source).join(", ");
    const marker = L.marker(group[0].position, {
      title: label, alt: label, icon: L.divIcon({html: pin, className:"", iconSize:[28,28],iconAnchor:[14,14]})
    }).addTo(pins).bindPopup(() => popup(group), {maxHeight:215,minWidth:140});
    for (const record of group) markers.set(record.id, marker);
  }
}

function card(record) {
  const button = element("button", undefined, "card");
  const frame = element("span", undefined, "photo");
  frame.style.setProperty("--tone", colors[record.color]);
  frame.append(record.photo ? photo(record) : "Photo unavailable");
  const label = element("strong");
  label.append(swatch(record.color), record.color);
  button.append(frame, label, element("small", record.source));
  button.addEventListener("click", () => {
    const marker = markers.get(record.id);
    if (marker) {
      $("map").scrollIntoView({block:"center"});
      map.setView(marker.getLatLng(), Math.max(map.getZoom(), 14), {animate:false});
      marker.openPopup();
    } else if (record.photo) {
      window.open(record.photo, "_blank", "noopener");
    }
  });
  return button;
}

function render() {
  const shown = visibleRecords();
  drawPins(shown);
  fit(shown);
  $("fit").disabled = !map || !shown.some(record => record.position);
  $("gallery").replaceChildren(...shown.map(card));
  $("status").textContent = shown.length + " of " + observations.length + " observations";
  $("message").textContent = shown.length ? (photosFailed ? "Some photos could not load." : "")
    : selected === all ? "The collection is waiting for its first observation."
    : "No " + selected.toLowerCase() + " observations yet. Pick another color or add your own.";
  $("retry").hidden = !photosFailed;
}

async function load() {
  $("filters").inert = true;
  $("retry").hidden = true;
  $("message").textContent = "";
  $("status").textContent = "Loading observations…";
  try {
    observations = await readObservations();
    render();
  } catch {
    $("status").textContent = "Observations unavailable";
    $("message").textContent = "The public survey could not be reached. Try again in a moment.";
    $("retry").hidden = false;
  } finally {
    $("filters").inert = false;
  }
}

buildFilters();
initializeMap();
$("fit").addEventListener("click", () => fit(visibleRecords()));
$("retry").addEventListener("click", load);
load();
