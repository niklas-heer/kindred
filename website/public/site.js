// Interactive sample family tree for kindred.nheer.io.
// All sample people and memories are invented public fixtures.
// Only six fixed action names are ever counted, each at most once per page load.

const ALLOWED_ACTIONS = new Set([
  "view",
  "explore",
  "demo",
  "docs",
  "github",
  "video",
]);
const counted = new Set();

async function countAction(action) {
  if (
    !ALLOWED_ACTIONS.has(action) ||
    location.origin !== "https://kindred.nheer.io" ||
    navigator.webdriver ||
    navigator.globalPrivacyControl ||
    navigator.doNotTrack === "1" ||
    counted.has(action)
  ) {
    return;
  }
  counted.add(action);
  try {
    await fetch("/_events/" + action, {
      method: "POST",
      headers: { "X-Site-Event": "1" },
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      keepalive: true,
    });
  } catch {
    // Everything on the page works offline or when counting fails.
  }
}

function onVisible() {
  if (document.visibilityState !== "visible") return;
  countAction("view");
  document.removeEventListener("visibilitychange", onVisible);
}
document.addEventListener("visibilitychange", onVisible);
onVisible();

for (const link of document.querySelectorAll("a[data-count]")) {
  link.addEventListener("click", () => countAction(link.dataset.count));
}

// --- Fictional sample datasets (from Kindred's public demo generators) ---

const HOUSES = {
  lindqvist: { name: "Lindqvist", field: "#2f5f9e", field2: "#f1efe9", division: "cross", charge: "star", chargeColor: "#e2bd6b" },
  ashworth: { name: "Ashworth", field: "#a3352b", field2: "#e2bd6b", division: "chevron", charge: "tower", chargeColor: "#f3f1ea" },
  sjoberg: { name: "Sjöberg", field: "#ece9e1", field2: "#22262e", division: "saltire", charge: "rose", chargeColor: "#2f5f9e" },
  valcourt: { name: "House Valcourt", field: "#dfba5d", field2: "#284f88", division: "quarterly", charge: "crown", chargeColor: "#a3352b" },
  ostrel: { name: "House Ostrel", field: "#2f6b47", field2: "#22262e", division: "cross", charge: "diamond", chargeColor: "#e2bd6b" },
  sauvel: { name: "House Sauvel", field: "#284f88", field2: "#ece9e1", division: "chevron", charge: "star", chargeColor: "#e2bd6b" },
};

const FAMILIES = {
  modern: {
    id: "modern",
    title: "The Lindqvist-Ashworth Family",
    subtitle: "Fictional sample · 3 generations of 6 in the live demo",
    crestHouse: "lindqvist",
    focusLensLabel: "Living",
    defaultSelected: "kerstin",
    defaultPerspective: "kerstin",
    generations: [
      { label: "Generation I", groups: [["kjell", "alice"]] },
      { label: "Generation II", groups: [["signe", "anders"], ["erik"]] },
      { label: "Generation III", groups: [["kerstin", "simon"], ["henrik"]] },
    ],
    unions: [
      { a: "kjell", b: "alice", year: "1954", children: ["signe", "erik"] },
      { a: "signe", b: "anders", year: "1982", children: ["kerstin", "henrik"] },
      { a: "kerstin", b: "simon", year: "2014", children: [] },
    ],
    people: {
      kjell: {
        id: "kjell",
        name: "Kjell Lindqvist",
        shortName: "Kjell",
        sex: "m",
        years: "1928-2008",
        place: "Gothenburg",
        role: "Boat builder",
        house: "lindqvist",
        living: false,
        focusMatch: false,
        portrait: { bg: "#2e465c", skin: "#e7c4a5", hair: "#d8d6cf", hairStyle: "short", beard: "trim", coat: "#3b5848", glasses: true },
        facts: [
          ["Born", "May 1928 in Gothenburg"],
          ["Died", "October 2008, aged 80"],
          ["Occupation", "Boat builder"],
          ["Favourite thing", "Sailing and bread baking"],
        ],
        life: [
          ["1928", "Born in Gothenburg, Sweden"],
          ["1946", "Apprenticed at a wooden boatyard on the west coast"],
          ["1954", "Married Alice Ashworth in Freiburg"],
          ["1957", "Daughter Signe born in Lund"],
          ["1962", "Son Erik born in Lund"],
          ["2008", "Died peacefully in Gothenburg"],
        ],
        memory: {
          title: "The larch skiff",
          quote: "Kjell built a fourteen-foot skiff over three winters and let every grandchild paint one plank under the thwarts.",
          meta: "Added by Signe Lindqvist · Sample Chronicle entry",
        },
      },
      alice: {
        id: "alice",
        name: "Alice Ashworth",
        shortName: "Alice",
        sex: "f",
        years: "1930-2016",
        place: "Freiburg",
        role: "Midwife",
        house: "ashworth",
        living: false,
        focusMatch: false,
        portrait: { bg: "#5b3b37", skin: "#eccab0", hair: "#dedad0", hairStyle: "bun", coat: "#7c3f38", pearls: true },
        facts: [
          ["Born", "March 1930 in Freiburg"],
          ["Died", "September 2016, aged 86"],
          ["Occupation", "Midwife"],
          ["Favourite food", "Cardamom buns and dark rye"],
        ],
        life: [
          ["1930", "Born in Freiburg"],
          ["1951", "Completed midwifery training in Bristol"],
          ["1954", "Married Kjell Lindqvist in Freiburg"],
          ["1978", "Moved with Kjell to a terraced house near Gothenburg"],
          ["2016", "Died in Gothenburg"],
        ],
        memory: {
          title: "Bristol, 2003",
          quote: "The summer we drove up to Bristol with the caravan, Granny Alice sang the whole way and nobody minded.",
          meta: "Added by Kerstin Sjöberg · Sample Chronicle entry",
        },
      },
      signe: {
        id: "signe",
        name: "Signe Lindqvist",
        shortName: "Signe",
        sex: "f",
        years: "b. 1957",
        place: "Lund",
        role: "Architect",
        house: "lindqvist",
        living: true,
        focusMatch: true,
        portrait: { bg: "#2e4d4a", skin: "#e3bc9a", hair: "#7a5337", hairStyle: "bob", coat: "#2c5f52", glasses: true },
        facts: [
          ["Born", "1957 in Lund"],
          ["Lives in", "Gothenburg"],
          ["Occupation", "Architect"],
          ["Favourite thing", "Gardening and cross-country skiing"],
        ],
        life: [
          ["1957", "Born in Lund"],
          ["1981", "Graduated in architecture in Stockholm"],
          ["1982", "Married Anders Sjöberg in Uppsala"],
          ["1986", "Daughter Kerstin born in Gothenburg"],
          ["1989", "Son Henrik born in Gothenburg"],
        ],
        memory: {
          title: "Yellow oilcloth",
          quote: "A wood stove that was never allowed to go out, a yellow oilcloth on the table, and a jar of cardamom buns above the sink.",
          meta: "Question of the week · Sample answer",
        },
      },
      anders: {
        id: "anders",
        name: "Anders Sjöberg",
        shortName: "Anders",
        sex: "m",
        years: "b. 1955",
        place: "Uppsala",
        role: "Secondary teacher",
        house: "sjoberg",
        living: true,
        focusMatch: true,
        portrait: { bg: "#394457", skin: "#eac7a7", hair: "#9f9b93", hairStyle: "parted", beard: "moustache", coat: "#45536b" },
        facts: [
          ["Born", "1955 in Uppsala"],
          ["Lives in", "Gothenburg"],
          ["Occupation", "Secondary teacher"],
          ["Favourite thing", "Birdwatching and chess"],
        ],
        life: [
          ["1955", "Born in Uppsala"],
          ["1979", "Started teaching history in Uppsala"],
          ["1982", "Married Signe Lindqvist"],
          ["1985", "Moved to Gothenburg"],
        ],
        memory: {
          title: "Sunday crosswords",
          quote: "Anders keeps a tin of sharpened pencils beside the kitchen radio and never checks the answers until Tuesday.",
          meta: "Added by Henrik Sjöberg · Sample Chronicle entry",
        },
      },
      erik: {
        id: "erik",
        name: "Erik Lindqvist",
        shortName: "Erik",
        sex: "m",
        years: "b. 1962",
        place: "Whitby",
        role: "Nurse",
        house: "lindqvist",
        living: true,
        focusMatch: true,
        portrait: { bg: "#35495c", skin: "#d9b08c", hair: "#c2bdb4", hairStyle: "short", coat: "#3f657d" },
        facts: [
          ["Born", "1962 in Lund"],
          ["Lives in", "Whitby"],
          ["Occupation", "Nurse"],
          ["House role", "Head of House Lindqvist"],
        ],
        life: [
          ["1962", "Born in Lund"],
          ["1986", "Trained as a community nurse in Leeds"],
          ["1994", "Settled in Whitby on the Yorkshire coast"],
          ["2020", "Started scanning the family's photograph boxes"],
        ],
        memory: {
          title: "The North Sea thermos",
          quote: "Whenever anyone visits Whitby, Erik insists on a walk along the pier with mint tea in a dented steel flask.",
          meta: "Added by Kerstin Sjöberg · Sample Chronicle entry",
        },
      },
      kerstin: {
        id: "kerstin",
        name: "Kerstin Sjöberg",
        shortName: "Kerstin",
        sex: "f",
        years: "b. 1986",
        place: "Gothenburg",
        role: "Carpenter",
        house: "sjoberg",
        living: true,
        focusMatch: true,
        portrait: { bg: "#4a384f", skin: "#8d5b3e", hair: "#2a1e18", hairStyle: "long", coat: "#9c4352", earrings: true },
        facts: [
          ["Born", "1986 in Gothenburg"],
          ["Lives in", "Gothenburg"],
          ["Occupation", "Carpenter"],
          ["Favourite food", "Pancakes with lingonberry"],
        ],
        life: [
          ["1986", "Born in Gothenburg"],
          ["2009", "Opened a small joinery workshop with two friends"],
          ["2014", "Married Simon Nyberg in Malmö"],
          ["2025", "Built the family's oak dining bench from salvaged pine and ash"],
        ],
        memory: {
          title: "The workshop radio",
          quote: "Every shelf in our hall still smells faintly of cedar shavings from Kerstin's first workshop.",
          meta: "Added by Simon Nyberg · Sample Chronicle entry",
        },
      },
      simon: {
        id: "simon",
        name: "Simon Nyberg",
        shortName: "Simon",
        sex: "m",
        years: "b. 1985",
        place: "Malmö",
        role: "Civil engineer",
        house: "sjoberg",
        living: true,
        focusMatch: true,
        portrait: { bg: "#324943", skin: "#eccab1", hair: "#c49a52", hairStyle: "parted", beard: "trim", coat: "#375b4f", glasses: true },
        facts: [
          ["Born", "1985 in Malmö"],
          ["Lives in", "Gothenburg"],
          ["Occupation", "Civil engineer"],
          ["Favourite thing", "Long walks and ferry timetables"],
        ],
        life: [
          ["1985", "Born in Malmö"],
          ["2010", "Completed civil engineering degree in Lund"],
          ["2014", "Married Kerstin Sjöberg"],
          ["2018", "Led bridge restoration work in Bohuslän"],
        ],
        memory: {
          title: "Moving day",
          quote: "We are in! The new flat has a balcony just big enough for two chairs and Mum's geraniums, and the kettle has been found.",
          meta: "Family feed update · Sample post",
        },
      },
      henrik: {
        id: "henrik",
        name: "Henrik Sjöberg",
        shortName: "Henrik",
        sex: "m",
        years: "b. 1989",
        place: "Copenhagen",
        role: "Bakery owner",
        house: "sjoberg",
        living: true,
        focusMatch: true,
        portrait: { bg: "#4e4433", skin: "#e6c1a0", hair: "#5a3d27", hairStyle: "short", coat: "#85623a" },
        facts: [
          ["Born", "1989 in Gothenburg"],
          ["Lives in", "Copenhagen"],
          ["Occupation", "Bakery owner"],
          ["Cookbook", "Keeps Granny Alice's cardamom bun recipe"],
        ],
        life: [
          ["1989", "Born in Gothenburg"],
          ["2012", "Trained as a sourdough baker in Copenhagen"],
          ["2019", "Opened a neighbourhood bakery"],
          ["2024", "Added six heirloom recipes to the family Cookbook"],
        ],
        memory: {
          title: "Granny Alice's cardamom buns",
          quote: "Written down from memory, so the quantities are guesses: 250 g flour, ground cardamom seeds, and a little patience.",
          meta: "Cookbook note · Sample recipe",
        },
      },
    },
  },
  realm: {
    id: "realm",
    title: "The Realm of Aurelmarch",
    subtitle: "Fictional chronicle · 3 generations of 12 in the live demo",
    crestHouse: "valcourt",
    focusLensLabel: "House Valcourt",
    defaultSelected: "ulric",
    defaultPerspective: "ulric",
    generations: [
      { label: "Generation IX · c. 1087", groups: [["anselm", "yolande"]] },
      { label: "Generation X · c. 1119", groups: [["blanche"], ["ulric", "clemence"]] },
      { label: "Generation XI · c. 1151", groups: [["hawise", "blaise"], ["sigebert"]] },
    ],
    unions: [
      { a: "anselm", b: "yolande", year: "1115", children: ["blanche", "ulric"] },
      { a: "ulric", b: "clemence", year: "1142", children: ["hawise", "sigebert"] },
      { a: "hawise", b: "blaise", year: "1168", children: [] },
    ],
    people: {
      anselm: {
        id: "anselm",
        name: "King Anselm",
        shortName: "Anselm",
        sex: "m",
        years: "1088-1145",
        place: "Saint-Aubin",
        role: "King of Aurelmarch",
        house: "valcourt",
        living: false,
        focusMatch: true,
        portrait: { bg: "#4a432b", skin: "#e1bd9c", hair: "#9b8e78", hairStyle: "short", beard: "full", coat: "#6e4c2a", crown: "crown" },
        facts: [
          ["Born", "1088 in Saint-Aubin"],
          ["Died", "1145, aged 57"],
          ["Title", "King of Aurelmarch"],
          ["House motto", "Par la lance et la lumière"],
        ],
        life: [
          ["1088", "Born at Saint-Aubin"],
          ["1115", "Married Yolande of House Ostrel"],
          ["1119", "Son Ulric born in Draille"],
          ["1131", "Chartered the river bridge at Cressy Ford"],
          ["1145", "Died in Saint-Aubin; succeeded by Ulric"],
        ],
        memory: {
          title: "The Bridge Charter of 1131",
          quote: "Anselm weighed tolls against goodwill and freed grain carts from bridge dues during every harvest month.",
          meta: "Chronicle of Saint-Aubin · Sample entry",
        },
      },
      yolande: {
        id: "yolande",
        name: "Yolande Ostrel",
        shortName: "Yolande",
        sex: "f",
        years: "1088-1124",
        place: "Ostrand",
        role: "Queen consort",
        house: "ostrel",
        living: false,
        focusMatch: false,
        portrait: { bg: "#2f4739", skin: "#e6c3a4", hair: "#5a3c24", hairStyle: "long", coat: "#356146", crown: "circlet" },
        facts: [
          ["Born", "1088 in Ostrand"],
          ["Died", "1124, aged 36"],
          ["House", "House Ostrel"],
          ["Motto", "Charge at the first sound of the horn"],
        ],
        life: [
          ["1088", "Born in Ostrand"],
          ["1115", "Married King Anselm to seal the eastern truce"],
          ["1117", "Daughter Blanche born"],
          ["1119", "Son Ulric born"],
          ["1124", "Died at Saint-Aubin"],
        ],
        memory: {
          title: "The herb garden at Ostrand",
          quote: "Yolande brought rosemary cuttings from Ostrand that still border the cloister walk in Saint-Aubin.",
          meta: "Abbey ledger of Fontgaillard · Sample entry",
        },
      },
      blanche: {
        id: "blanche",
        name: "Blanche Valcourt",
        shortName: "Blanche",
        sex: "f",
        years: "1117-1183",
        place: "Valmorel",
        role: "Duchess of Valmorel",
        house: "valcourt",
        living: false,
        focusMatch: true,
        portrait: { bg: "#3e374b", skin: "#e8c6a8", hair: "#3d2a1f", hairStyle: "bun", coat: "#5a3d66", crown: "circlet" },
        facts: [
          ["Born", "1117 in Saint-Aubin"],
          ["Died", "1183, aged 66"],
          ["Title", "Duchess of Valmorel"],
          ["Traits", "Patient, scholar"],
        ],
        life: [
          ["1117", "Born in Saint-Aubin"],
          ["1139", "Named Duchess of Valmorel"],
          ["1162", "Endowed the scriptorium at Sainte-Mélisse"],
          ["1183", "Died in Valmorel"],
        ],
        memory: {
          title: "Blanche's ledger",
          quote: "Every clerk in Valmorel knew Blanche checked the grain tallies herself before signing a single seal.",
          meta: "Chronicle of Valmorel · Sample entry",
        },
      },
      ulric: {
        id: "ulric",
        name: "King Ulric the Pious",
        shortName: "Ulric",
        sex: "m",
        years: "1119-1186",
        place: "Draille",
        role: "King of Aurelmarch",
        house: "valcourt",
        living: false,
        focusMatch: true,
        portrait: { bg: "#594c2e", skin: "#deb996", hair: "#c9c1b0", hairStyle: "short", beard: "full", coat: "#284c7d", crown: "crown" },
        facts: [
          ["Born", "December 1119 in Draille"],
          ["Died", "1186, aged 67"],
          ["Title", "King of Aurelmarch"],
          ["Traits", "Pious, gregarious, patient"],
        ],
        life: [
          ["1119", "Born in Draille"],
          ["1142", "Married Clemence Sauvel"],
          ["1145", "Crowned King of Aurelmarch after Anselm's death"],
          ["1151", "Daughter Hawise born"],
          ["1153", "Son Sigebert born"],
          ["1186", "Died in Saint-Aubin after a forty-one-year reign"],
        ],
        memory: {
          title: "The quiet council",
          quote: "Ulric preferred a long winter supper with rival dukes to a summer march, and kept forty years of peace along the Marr.",
          meta: "Compiled by Hawise Valcourt · Sample Chronicle entry",
        },
      },
      clemence: {
        id: "clemence",
        name: "Clemence Sauvel",
        shortName: "Clemence",
        sex: "f",
        years: "1119-1156",
        place: "Corvenne",
        role: "Queen consort",
        house: "sauvel",
        living: false,
        focusMatch: false,
        portrait: { bg: "#2c3d59", skin: "#9e6b4b", hair: "#261b15", hairStyle: "long", coat: "#2d538a", crown: "circlet" },
        facts: [
          ["Born", "1119 in Corvenne"],
          ["Died", "1156, aged 37"],
          ["House", "House Sauvel"],
          ["Motto", "Sans peur, sans sel"],
        ],
        life: [
          ["1119", "Born in Corvenne"],
          ["1142", "Married Ulric Valcourt"],
          ["1151", "Daughter Hawise born"],
          ["1153", "Son Sigebert born"],
          ["1156", "Died in Saint-Aubin"],
        ],
        memory: {
          title: "Letters from Corvenne",
          quote: "Clemence wrote weekly to her brothers in Corvenne; twelve of her letters survive in the realm archive.",
          meta: "Archive of Ardelle · Sample entry",
        },
      },
      hawise: {
        id: "hawise",
        name: "Hawise Valcourt",
        shortName: "Hawise",
        sex: "f",
        years: "1151-1207",
        place: "Ardelle",
        role: "Chronicler of Ardelle",
        house: "valcourt",
        living: false,
        focusMatch: true,
        portrait: { bg: "#3b4757", skin: "#c89572", hair: "#473021", hairStyle: "bob", coat: "#7d4b32", crown: "circlet" },
        facts: [
          ["Born", "1151 in Saint-Aubin"],
          ["Died", "1207, aged 56"],
          ["Role", "Chronicler of Ardelle"],
          ["House", "House Valcourt"],
        ],
        life: [
          ["1151", "Born in Saint-Aubin"],
          ["1168", "Married Blaise Rousse of Brisach"],
          ["1187", "Began the roll of houses for Aurelmarch"],
          ["1207", "Died in Ardelle"],
        ],
        memory: {
          title: "The Roll of Shields",
          quote: "Hawise sketched twelve house shields in the margin of her chronicle so later copyists would never confuse the tinctures.",
          meta: "Chronicle of Ardelle · Sample entry",
        },
      },
      blaise: {
        id: "blaise",
        name: "Blaise Rousse",
        shortName: "Blaise",
        sex: "m",
        years: "1147-1202",
        place: "Brisach",
        role: "Count of Brisach",
        house: "sauvel",
        living: false,
        focusMatch: false,
        portrait: { bg: "#4a3930", skin: "#e0bb9a", hair: "#4c3526", hairStyle: "parted", beard: "trim", coat: "#5d4636" },
        facts: [
          ["Born", "1147 in Brisach"],
          ["Died", "1202, aged 55"],
          ["Title", "Count of Brisach"],
          ["Married", "Hawise Valcourt in 1168"],
        ],
        life: [
          ["1147", "Born in Brisach"],
          ["1168", "Married Hawise Valcourt"],
          ["1180", "Rebuilt the stone granary above Brisach"],
          ["1202", "Died in Brisach"],
        ],
        memory: {
          title: "Winter stores",
          quote: "Blaise kept two years of rye in the high loft and opened the doors to neighbouring parishes in the frost of 1192.",
          meta: "Brisach register · Sample entry",
        },
      },
      sigebert: {
        id: "sigebert",
        name: "King Sigebert",
        shortName: "Sigebert",
        sex: "m",
        years: "1153-1206",
        place: "Saint-Aubin",
        role: "King of Aurelmarch",
        house: "valcourt",
        living: false,
        focusMatch: true,
        portrait: { bg: "#3d4633", skin: "#cc9a76", hair: "#3d2b1f", hairStyle: "short", coat: "#2c5442", crown: "crown" },
        facts: [
          ["Born", "1153 in Saint-Aubin"],
          ["Died", "1206, aged 53"],
          ["Title", "King of Aurelmarch"],
          ["House", "House Valcourt"],
        ],
        life: [
          ["1153", "Born in Saint-Aubin"],
          ["1186", "Succeeded his father Ulric as King of Aurelmarch"],
          ["1194", "Confirmed the town charters of Draille and Ardelle"],
          ["1206", "Died in Saint-Aubin"],
        ],
        memory: {
          title: "The charter chest",
          quote: "Sigebert ordered copies of every town charter kept in two separate abbeys so no fire could erase them.",
          meta: "Chronicle of Saint-Aubin · Sample entry",
        },
      },
    },
  },
};

// --- Kinship graph & label engine ---

function buildGraph(family) {
  const parents = {};
  const children = {};
  const spouses = {};
  for (const id of Object.keys(family.people)) {
    parents[id] = [];
    children[id] = [];
    spouses[id] = [];
  }
  for (const u of family.unions) {
    spouses[u.a].push(u.b);
    spouses[u.b].push(u.a);
    for (const c of u.children) {
      parents[c].push(u.a, u.b);
      children[u.a].push(c);
      children[u.b].push(c);
    }
  }
  return { parents, children, spouses };
}

function findKinship(family, graph, fromId, toId) {
  if (fromId === toId) {
    return {
      short: "You",
      sentence: "This is you",
      pathText: `Every card in the tree shows how they relate to ${family.people[fromId].shortName}.`,
      nodeIds: [fromId],
    };
  }
  // BFS over parent (P), child (C), spouse (S) edges.
  const queue = [{ id: fromId, steps: [], nodes: [fromId] }];
  const seen = new Set([fromId]);
  let found = null;
  while (queue.length > 0) {
    const cur = queue.shift();
    if (cur.id === toId) {
      found = cur;
      break;
    }
    const nexts = [
      ...graph.spouses[cur.id].map((id) => ({ id, edge: "S" })),
      ...graph.parents[cur.id].map((id) => ({ id, edge: "P" })),
      ...graph.children[cur.id].map((id) => ({ id, edge: "C" })),
    ];
    for (const n of nexts) {
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      queue.push({ id: n.id, steps: [...cur.steps, n.edge], nodes: [...cur.nodes, n.id] });
    }
  }
  if (!found) {
    return { short: "Relative", sentence: "Connected in this family", pathText: "", nodeIds: [] };
  }

  const code = found.steps.join("");
  const target = family.people[toId];
  const f = target.sex === "f";
  const firstParent = found.nodes.length >= 2 ? family.people[found.nodes[1]] : null;
  const side = firstParent ? (firstParent.sex === "f" ? "Maternal" : "Paternal") : "";

  const labels = {
    S: f ? "Wife" : "Husband",
    P: f ? "Mother" : "Father",
    C: f ? "Daughter" : "Son",
    PC: f ? "Sister" : "Brother",
    PP: `${side} ${f ? "grandmother" : "grandfather"}`,
    CC: f ? "Granddaughter" : "Grandson",
    PPC: `${side} ${f ? "aunt" : "uncle"}`,
    PCC: f ? "Niece" : "Nephew",
    PCS: f ? "Sister-in-law" : "Brother-in-law",
    SPC: f ? "Sister-in-law" : "Brother-in-law",
    SP: f ? "Mother-in-law" : "Father-in-law",
    CS: f ? "Daughter-in-law" : "Son-in-law",
    SPP: `Spouse's ${f ? "grandmother" : "grandfather"}`,
    CCS: f ? "Grandson's wife" : "Granddaughter's husband",
    PCCS: f ? "Nephew's wife" : "Niece's husband",
    PPCS: `${side} ${f ? "uncle's wife" : "aunt's husband"}`,
    SPPC: `Spouse's ${f ? "aunt" : "uncle"}`,
  };
  const label = labels[code] || "Relative";
  const pathNames = found.nodes.map((id) => family.people[id].shortName).join(" → ");
  return {
    short: label,
    sentence: `Your ${label.toLowerCase()}`,
    pathText: `Path: ${pathNames}`,
    nodeIds: found.nodes,
  };
}

function getDirectLineIds(graph, selectedId) {
  const set = new Set([selectedId]);
  const up = [selectedId];
  while (up.length) {
    const cur = up.pop();
    for (const p of graph.parents[cur]) {
      if (!set.has(p)) {
        set.add(p);
        up.push(p);
      }
    }
  }
  const down = [selectedId];
  while (down.length) {
    const cur = down.pop();
    for (const c of graph.children[cur]) {
      if (!set.has(c)) {
        set.add(c);
        down.push(c);
      }
    }
  }
  for (const s of graph.spouses[selectedId]) set.add(s);
  return set;
}

// --- Pure DOM SVG helpers (zero inline style attributes, strict CSP safe) ---

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl(tag, attrs = {}, children = []) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  for (const child of children) node.appendChild(child);
  return node;
}

let shieldCounter = 0;

function makeShieldSvg(houseKey) {
  const h = HOUSES[houseKey] || HOUSES.lindqvist;
  const clipId = `shield-clip-${++shieldCounter}`;
  const shape = "M24 3 L44 9.5 V26 C44 37.5 35.5 46 24 51 C12.5 46 4 37.5 4 26 V9.5 Z";
  const parts = [svgEl("path", { d: shape, fill: h.field })];

  if (h.division === "cross") {
    parts.push(
      svgEl("rect", { x: 19, y: 2, width: 10, height: 50, fill: h.field2 }),
      svgEl("rect", { x: 3, y: 20, width: 42, height: 10, fill: h.field2 }),
    );
  } else if (h.division === "chevron") {
    parts.push(svgEl("path", { d: "M2 37 L24 18 L46 37 L46 47 L24 28 L2 47 Z", fill: h.field2 }));
  } else if (h.division === "saltire") {
    parts.push(
      svgEl("path", { d: "M4 6 L44 46", stroke: h.field2, "stroke-width": 9 }),
      svgEl("path", { d: "M44 6 L4 46", stroke: h.field2, "stroke-width": 9 }),
    );
  } else if (h.division === "quarterly") {
    parts.push(
      svgEl("rect", { x: 24, y: 2, width: 22, height: 24, fill: h.field2 }),
      svgEl("rect", { x: 2, y: 26, width: 22, height: 26, fill: h.field2 }),
    );
  }

  if (h.charge === "star") {
    parts.push(
      svgEl("polygon", {
        points: "24,14 26.8,21.2 34.5,21.5 28.4,26.2 30.5,33.6 24,29.3 17.5,33.6 19.6,26.2 13.5,21.5 21.2,21.2",
        fill: h.chargeColor,
      }),
    );
  } else if (h.charge === "tower") {
    parts.push(
      svgEl("path", {
        d: "M17 34 V20 H19 V17 H22 V20 H26 V17 H29 V20 H31 V34 Z",
        fill: h.chargeColor,
      }),
    );
  } else if (h.charge === "rose") {
    parts.push(
      svgEl("circle", { cx: 24, cy: 25, r: 7.5, fill: h.chargeColor }),
      svgEl("circle", { cx: 24, cy: 25, r: 3, fill: "#e2bd6b" }),
    );
  } else if (h.charge === "crown") {
    parts.push(
      svgEl("path", {
        d: "M15 31 L16.5 19 L21 24 L24 17 L27 24 L31.5 19 L33 31 Z",
        fill: h.chargeColor,
      }),
    );
  } else if (h.charge === "diamond") {
    parts.push(svgEl("polygon", { points: "24,15 32,25 24,35 16,25", fill: h.chargeColor }));
  }

  return svgEl(
    "svg",
    { viewBox: "0 0 48 54", width: 24, height: 27, "aria-hidden": "true" },
    [
      svgEl("defs", {}, [svgEl("clipPath", { id: clipId }, [svgEl("path", { d: shape })])]),
      svgEl("g", { "clip-path": `url(#${clipId})` }, parts),
      svgEl("path", { d: shape, fill: "none", stroke: "#b8954f", "stroke-width": 2.4 }),
    ],
  );
}

let portraitCounter = 0;

function makePortraitSvg(p, size) {
  const clipId = `portrait-clip-${++portraitCounter}`;
  const d = p.portrait;
  const groupChildren = [
    svgEl("rect", { x: 0, y: 0, width: 80, height: 80, fill: d.bg }),
    // Soft shoulders
    svgEl("path", { d: "M14 82 C16 61 25 56 40 56 C55 56 64 61 66 82 Z", fill: d.coat }),
    // Neck
    svgEl("rect", { x: 34, y: 48, width: 12, height: 12, rx: 5, fill: d.skin }),
  ];

  // Back hair for long/bob styles
  if (d.hairStyle === "long") {
    groupChildren.push(
      svgEl("path", { d: "M21 36 C21 16 59 16 59 36 L60 64 C52 60 28 60 20 64 Z", fill: d.hair }),
    );
  } else if (d.hairStyle === "bob") {
    groupChildren.push(
      svgEl("path", { d: "M21 36 C21 17 59 17 59 36 L58 52 C51 50 29 50 22 52 Z", fill: d.hair }),
    );
  } else if (d.hairStyle === "bun") {
    groupChildren.push(svgEl("circle", { cx: 40, cy: 17, r: 9, fill: d.hair }));
  }

  // Head
  groupChildren.push(svgEl("ellipse", { cx: 40, cy: 36, rx: 14, ry: 16.5, fill: d.skin }));

  // Front hair
  if (d.hairStyle === "short" || d.hairStyle === "parted") {
    groupChildren.push(
      svgEl("path", {
        d: d.hairStyle === "parted"
          ? "M25 34 C25 18 55 18 55 34 C51 26 42 25 36 27 C31 28 28 31 25 34 Z"
          : "M25 33 C26 18 54 18 55 33 C49 26 31 26 25 33 Z",
        fill: d.hair,
      }),
    );
  } else {
    groupChildren.push(
      svgEl("path", {
        d: "M25 33 C26 18 54 18 55 33 C49 24 31 24 25 33 Z",
        fill: d.hair,
      }),
    );
  }

  // Eyes and quiet smile
  groupChildren.push(
    svgEl("circle", { cx: 34.5, cy: 36, r: 1.7, fill: "#1e1a16" }),
    svgEl("circle", { cx: 45.5, cy: 36, r: 1.7, fill: "#1e1a16" }),
    svgEl("path", {
      d: "M35.5 43.5 Q40 46.5 44.5 43.5",
      fill: "none",
      stroke: "#5c3b2c",
      "stroke-width": 1.6,
      "stroke-linecap": "round",
    }),
  );

  // Beard / moustache
  if (d.beard === "full") {
    groupChildren.push(
      svgEl("path", { d: "M27 39 C27 52 33 55 40 55 C47 55 53 52 53 39 C49 45 31 45 27 39 Z", fill: d.hair }),
    );
  } else if (d.beard === "trim") {
    groupChildren.push(
      svgEl("path", { d: "M29 42 C30 50 35 53 40 53 C45 53 50 50 51 42 C46 47 34 47 29 42 Z", fill: d.hair, opacity: 0.78 }),
    );
  } else if (d.beard === "moustache") {
    groupChildren.push(
      svgEl("path", { d: "M34 42 Q40 40 46 42", fill: "none", stroke: d.hair, "stroke-width": 2.4, "stroke-linecap": "round" }),
    );
  }

  // Glasses
  if (d.glasses) {
    groupChildren.push(
      svgEl("circle", { cx: 34.5, cy: 36, r: 4.3, fill: "none", stroke: "#d9c48a", "stroke-width": 1.3 }),
      svgEl("circle", { cx: 45.5, cy: 36, r: 4.3, fill: "none", stroke: "#d9c48a", "stroke-width": 1.3 }),
      svgEl("line", { x1: 38.8, y1: 36, x2: 41.2, y2: 36, stroke: "#d9c48a", "stroke-width": 1.3 }),
    );
  }

  // Earrings / pearls
  if (d.earrings) {
    groupChildren.push(
      svgEl("circle", { cx: 25.5, cy: 40, r: 2.3, fill: "none", stroke: "#e2bd6b", "stroke-width": 1.3 }),
      svgEl("circle", { cx: 54.5, cy: 40, r: 2.3, fill: "none", stroke: "#e2bd6b", "stroke-width": 1.3 }),
    );
  }
  if (d.pearls) {
    for (const x of [33, 36.5, 40, 43.5, 47]) {
      groupChildren.push(svgEl("circle", { cx: x, cy: 58.5, r: 1.5, fill: "#f2ece0" }));
    }
  }

  // Crown / circlet for Aurelmarch rulers
  if (d.crown === "crown") {
    groupChildren.push(
      svgEl("path", {
        d: "M27 24 L29 14 L34.5 19 L40 12 L45.5 19 L51 14 L53 24 Z",
        fill: "#e2bd6b",
        stroke: "#8c6925",
        "stroke-width": 1.1,
      }),
    );
  } else if (d.crown === "circlet") {
    groupChildren.push(
      svgEl("path", {
        d: "M27 24 Q40 20 53 24",
        fill: "none",
        stroke: "#e2bd6b",
        "stroke-width": 2.4,
      }),
      svgEl("circle", { cx: 40, cy: 21.5, r: 2, fill: "#e2bd6b" }),
    );
  }

  return svgEl(
    "svg",
    { viewBox: "0 0 80 80", width: size, height: size, "aria-hidden": "true" },
    [
      svgEl("defs", {}, [svgEl("clipPath", { id: clipId }, [svgEl("circle", { cx: 40, cy: 40, r: 37 })])]),
      svgEl("g", { "clip-path": `url(#${clipId})` }, groupChildren),
      svgEl("circle", { cx: 40, cy: 40, r: 37, fill: "none", stroke: "#b8954f", "stroke-width": 2.5 }),
    ],
  );
}

// --- Interactive sample state & rendering ---

const state = {
  familyId: "modern",
  selectedId: FAMILIES.modern.defaultSelected,
  perspectiveId: FAMILIES.modern.defaultPerspective,
  lens: "all",
  sampleTheme: "codex",
  inspectorTab: "overview",
};

const frameEl = document.getElementById("sample-frame");
const crestEl = document.getElementById("sample-crest");
const familyNameEl = document.getElementById("sample-family-name");
const familySubEl = document.getElementById("sample-family-sub");
const perspectiveNameEl = document.getElementById("perspective-name");
const stageEl = document.getElementById("tree-stage");
const linesSvg = document.getElementById("tree-lines");
const rowsEl = document.getElementById("tree-rows");
const lensFocusBtn = document.getElementById("lens-focus-btn");
const statusEl = document.getElementById("sample-status");

const inspectorPortraitEl = document.getElementById("inspector-portrait");
const inspectorHouseEl = document.getElementById("inspector-house");
const inspectorNameEl = document.getElementById("inspector-name");
const inspectorYearsEl = document.getElementById("inspector-years");
const inspectorRoleEl = document.getElementById("inspector-role");
const kinshipRelEl = document.getElementById("kinship-rel");
const kinshipPathEl = document.getElementById("kinship-path");
const setPerspectiveBtn = document.getElementById("set-perspective");
const inspectorPanelEl = document.getElementById("inspector-panel");

function announce(text) {
  if (statusEl) statusEl.textContent = text;
}

function drawConnectors(family, graph, directIds) {
  if (!stageEl || !linesSvg) return;
  linesSvg.replaceChildren();
  const stageRect = stageEl.getBoundingClientRect();
  if (stageRect.width < 10 || stageRect.height < 10) return;

  linesSvg.setAttribute("viewBox", `0 0 ${stageRect.width} ${stageRect.height}`);

  const cardRect = (id) => {
    const btn = rowsEl.querySelector(`[data-person="${id}"]`);
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return {
      left: r.left - stageRect.left,
      right: r.right - stageRect.left,
      top: r.top - stageRect.top,
      bottom: r.bottom - stageRect.top,
      cx: r.left - stageRect.left + r.width / 2,
      cy: r.top - stageRect.top + r.height / 2,
    };
  };

  for (const u of family.unions) {
    const a = cardRect(u.a);
    const b = cardRect(u.b);
    if (!a || !b) continue;

    // Only draw horizontal spouse connector when partners are side-by-side.
    const sameRow = Math.abs(a.cy - b.cy) < 40;
    const spouseHighlighted =
      state.lens === "direct" && directIds.has(u.a) && directIds.has(u.b);
    const spouseClass =
      state.lens === "direct"
        ? spouseHighlighted
          ? "tree-line tree-line-hl"
          : "tree-line tree-line-dim"
        : "tree-line";

    if (sameRow) {
      const leftCard = a.cx < b.cx ? a : b;
      const rightCard = a.cx < b.cx ? b : a;
      linesSvg.appendChild(
        svgEl("line", {
          x1: leftCard.right,
          y1: (leftCard.cy + rightCard.cy) / 2,
          x2: rightCard.left,
          y2: (leftCard.cy + rightCard.cy) / 2,
          class: spouseClass,
        }),
      );
    }

    if (u.children.length === 0) continue;

    const parentX = sameRow ? (a.cx + b.cx) / 2 : a.cx;
    const parentY = sameRow ? Math.max(a.bottom, b.bottom) : a.bottom;
    const childRects = u.children.map((id) => ({ id, r: cardRect(id) })).filter((c) => c.r);
    if (childRects.length === 0) continue;

    const minChildTop = Math.min(...childRects.map((c) => c.r.top));
    if (minChildTop <= parentY + 6) continue;
    const midY = parentY + (minChildTop - parentY) * 0.52;

    const anyChildHl =
      state.lens === "direct" &&
      (directIds.has(u.a) || directIds.has(u.b)) &&
      childRects.some((c) => directIds.has(c.id));

    linesSvg.appendChild(
      svgEl("line", {
        x1: parentX,
        y1: parentY,
        x2: parentX,
        y2: midY,
        class:
          state.lens === "direct"
            ? anyChildHl
              ? "tree-line tree-line-hl"
              : "tree-line tree-line-dim"
            : "tree-line",
      }),
    );

    const xs = [parentX, ...childRects.map((c) => c.r.cx)];
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    linesSvg.appendChild(
      svgEl("line", {
        x1: minX,
        y1: midY,
        x2: maxX,
        y2: midY,
        class: state.lens === "direct" ? "tree-line tree-line-dim" : "tree-line",
      }),
    );

    for (const c of childRects) {
      const hl =
        state.lens === "direct" &&
        directIds.has(c.id) &&
        (directIds.has(u.a) || directIds.has(u.b));
      const cls =
        state.lens === "direct"
          ? hl
            ? "tree-line tree-line-hl"
            : "tree-line tree-line-dim"
          : "tree-line";
      if (hl) {
        linesSvg.appendChild(
          svgEl("line", { x1: parentX, y1: midY, x2: c.r.cx, y2: midY, class: cls }),
        );
      }
      linesSvg.appendChild(
        svgEl("line", { x1: c.r.cx, y1: midY, x2: c.r.cx, y2: c.r.top, class: cls }),
      );
    }
  }
}

function renderInspector(family, graph, person, kinship) {
  inspectorPortraitEl.replaceChildren(makePortraitSvg(person, 76));

  const house = HOUSES[person.house];
  inspectorHouseEl.replaceChildren();
  if (house) {
    inspectorHouseEl.appendChild(makeShieldSvg(person.house));
    const span = document.createElement("span");
    span.textContent = house.name;
    inspectorHouseEl.appendChild(span);
  }

  inspectorNameEl.textContent = person.name;
  inspectorYearsEl.textContent = `${person.years} · ${person.place}`;
  inspectorRoleEl.textContent = person.role;

  kinshipRelEl.textContent = kinship.sentence;
  kinshipPathEl.textContent = kinship.pathText;

  if (person.id === state.perspectiveId) {
    setPerspectiveBtn.hidden = true;
  } else {
    setPerspectiveBtn.hidden = false;
    setPerspectiveBtn.textContent = `See tree as ${person.shortName}`;
  }

  // Update tab selection & panel aria-labelledby
  for (const btn of document.querySelectorAll(".itab")) {
    const active = btn.dataset.itab === state.inspectorTab;
    btn.setAttribute("aria-selected", String(active));
    if (active) inspectorPanelEl.setAttribute("aria-labelledby", btn.id);
  }

  inspectorPanelEl.replaceChildren();

  if (state.inspectorTab === "overview") {
    const dl = document.createElement("dl");
    dl.className = "facts-list";
    for (const [k, v] of person.facts) {
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = v;
      dl.append(dt, dd);
    }
    inspectorPanelEl.appendChild(dl);

    const closest = [
      ...graph.spouses[person.id].map((id) => ({ id, role: family.people[id].sex === "f" ? "Wife" : "Husband" })),
      ...graph.parents[person.id].map((id) => ({ id, role: family.people[id].sex === "f" ? "Mother" : "Father" })),
      ...graph.children[person.id].map((id) => ({ id, role: family.people[id].sex === "f" ? "Daughter" : "Son" })),
    ];

    if (closest.length > 0) {
      const block = document.createElement("div");
      block.className = "closest-block";
      const heading = document.createElement("p");
      heading.className = "closest-title";
      heading.textContent = "Closest family";
      const list = document.createElement("div");
      list.className = "closest-list";
      for (const rel of closest) {
        const target = family.people[rel.id];
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "rel-chip";
        chip.textContent = target.shortName;
        const roleTag = document.createElement("span");
        roleTag.textContent = rel.role;
        chip.appendChild(roleTag);
        chip.addEventListener("click", () => selectPerson(rel.id, true));
        list.appendChild(chip);
      }
      block.append(heading, list);
      inspectorPanelEl.appendChild(block);
    }
  } else if (state.inspectorTab === "life") {
    const ol = document.createElement("ol");
    ol.className = "timeline-list";
    for (const [year, detail] of person.life) {
      const li = document.createElement("li");
      const y = document.createElement("span");
      y.className = "timeline-year";
      y.textContent = year;
      const d = document.createElement("span");
      d.textContent = detail;
      li.append(y, d);
      ol.appendChild(li);
    }
    inspectorPanelEl.appendChild(ol);
  } else {
    const card = document.createElement("div");
    card.className = "memory-card";
    const title = document.createElement("p");
    title.className = "memory-title";
    title.textContent = person.memory.title;
    const quote = document.createElement("p");
    quote.className = "memory-quote";
    quote.textContent = person.memory.quote;
    const meta = document.createElement("p");
    meta.className = "memory-meta";
    meta.textContent = person.memory.meta;
    card.append(title, quote, meta);
    inspectorPanelEl.appendChild(card);
  }
}

function render() {
  if (!frameEl || !rowsEl) return;
  const family = FAMILIES[state.familyId];
  const graph = buildGraph(family);
  const directIds = getDirectLineIds(graph, state.selectedId);

  frameEl.dataset.sampleTheme = state.sampleTheme;
  crestEl.replaceChildren(makeShieldSvg(family.crestHouse));
  familyNameEl.textContent = family.title;
  familySubEl.textContent = family.subtitle;
  perspectiveNameEl.textContent = family.people[state.perspectiveId].name;
  lensFocusBtn.textContent = family.focusLensLabel;

  stageEl.setAttribute("aria-labelledby", state.familyId === "modern" ? "tab-modern" : "tab-realm");

  for (const btn of document.querySelectorAll("[data-family]")) {
    btn.setAttribute("aria-selected", String(btn.dataset.family === state.familyId));
  }
  for (const btn of document.querySelectorAll("[data-lens]")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.lens === state.lens));
  }
  for (const btn of document.querySelectorAll("button[data-sample-theme]")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.sampleTheme === state.sampleTheme));
  }

  rowsEl.replaceChildren();
  const unionYearMap = new Map();
  for (const u of family.unions) {
    unionYearMap.set(`${u.a}:${u.b}`, u.year);
    unionYearMap.set(`${u.b}:${u.a}`, u.year);
  }

  for (const gen of family.generations) {
    const row = document.createElement("div");
    row.className = "gen-row";

    const label = document.createElement("span");
    label.className = "gen-label";
    label.textContent = gen.label;
    row.appendChild(label);

    const cardsWrap = document.createElement("div");
    cardsWrap.className = "gen-cards";

    for (const group of gen.groups) {
      const container = document.createElement("div");
      container.className = group.length === 2 ? "couple-pair" : "single-slot";

      group.forEach((personId, index) => {
        const p = family.people[personId];
        const kin = findKinship(family, graph, state.perspectiveId, personId);
        const isSelected = personId === state.selectedId;
        const isDim =
          (state.lens === "direct" && !directIds.has(personId)) ||
          (state.lens === "focus" && !p.focusMatch);

        const card = document.createElement("button");
        card.type = "button";
        card.className = isDim ? "person-card is-dim" : "person-card";
        card.dataset.person = personId;
        card.setAttribute("aria-pressed", String(isSelected));

        const avatarWrap = document.createElement("div");
        avatarWrap.className = "card-avatar-wrap";
        avatarWrap.appendChild(makePortraitSvg(p, 52));
        const shieldWrap = document.createElement("span");
        shieldWrap.className = "card-shield";
        shieldWrap.appendChild(makeShieldSvg(p.house));
        avatarWrap.appendChild(shieldWrap);

        const nameEl = document.createElement("span");
        nameEl.className = "card-name";
        nameEl.textContent = p.name;

        const yearsEl = document.createElement("span");
        yearsEl.className = "card-years";
        yearsEl.textContent = p.years;

        const relEl = document.createElement("span");
        relEl.className = personId === state.perspectiveId ? "card-rel card-rel-self" : "card-rel";
        relEl.textContent = kin.short;

        card.append(avatarWrap, nameEl, yearsEl, relEl);
        card.addEventListener("click", () => selectPerson(personId, true));
        container.appendChild(card);

        if (group.length === 2 && index === 0) {
          const year = unionYearMap.get(`${group[0]}:${group[1]}`);
          if (year) {
            const badge = document.createElement("span");
            badge.className = "marriage-badge";
            badge.setAttribute("aria-label", `Married ${year}`);
            badge.textContent = `m. ${year}`;
            container.appendChild(badge);
          }
        }
      });

      cardsWrap.appendChild(container);
    }

    row.appendChild(cardsWrap);
    rowsEl.appendChild(row);
  }

  const selected = family.people[state.selectedId];
  const selectedKin = findKinship(family, graph, state.perspectiveId, state.selectedId);
  renderInspector(family, graph, selected, selectedKin);
  requestAnimationFrame(() => drawConnectors(family, graph, directIds));
}

function selectPerson(personId, userTriggered) {
  const family = FAMILIES[state.familyId];
  if (!family.people[personId]) return;
  state.selectedId = personId;
  if (userTriggered) countAction("explore");
  render();
  const p = family.people[personId];
  const graph = buildGraph(family);
  const kin = findKinship(family, graph, state.perspectiveId, personId);
  announce(`Selected ${p.name} (${kin.short.toLowerCase()}).`);
}

for (const btn of document.querySelectorAll("[data-family]")) {
  btn.addEventListener("click", () => {
    const id = btn.dataset.family;
    if (!FAMILIES[id] || id === state.familyId) return;
    state.familyId = id;
    state.selectedId = FAMILIES[id].defaultSelected;
    state.perspectiveId = FAMILIES[id].defaultPerspective;
    state.lens = "all";
    state.inspectorTab = "overview";
    countAction("explore");
    render();
    announce(`Showing the invented ${FAMILIES[id].title} sample.`);
  });
}

for (const btn of document.querySelectorAll("[data-lens]")) {
  btn.addEventListener("click", () => {
    state.lens = btn.dataset.lens;
    countAction("explore");
    render();
    const label = btn.textContent.trim();
    announce(`Tree lens set to ${label}.`);
  });
}

for (const btn of document.querySelectorAll("button[data-sample-theme]")) {
  btn.addEventListener("click", () => {
    state.sampleTheme = btn.dataset.sampleTheme;
    countAction("explore");
    render();
    announce(`Sample theme switched to ${btn.textContent.trim()}.`);
  });
}

for (const btn of document.querySelectorAll(".itab")) {
  btn.addEventListener("click", () => {
    state.inspectorTab = btn.dataset.itab;
    countAction("explore");
    render();
  });
}

if (setPerspectiveBtn) {
  setPerspectiveBtn.addEventListener("click", () => {
    const family = FAMILIES[state.familyId];
    state.perspectiveId = state.selectedId;
    countAction("explore");
    render();
    announce(`Viewing the tree from ${family.people[state.perspectiveId].name}'s perspective.`);
  });
}

// Keyboard arrow navigation for tablists
for (const tablist of document.querySelectorAll('[role="tablist"]')) {
  tablist.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    const currentIndex = tabs.indexOf(document.activeElement);
    if (currentIndex === -1) return;
    event.preventDefault();
    const delta = event.key === "ArrowRight" ? 1 : -1;
    const next = tabs[(currentIndex + delta + tabs.length) % tabs.length];
    next.focus();
    next.click();
  });
}

if (typeof ResizeObserver !== "undefined" && stageEl) {
  const ro = new ResizeObserver(() => {
    const family = FAMILIES[state.familyId];
    const graph = buildGraph(family);
    drawConnectors(family, graph, getDirectLineIds(graph, state.selectedId));
  });
  ro.observe(stageEl);
}

render();
