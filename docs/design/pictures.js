// Invented people, drawn pictures and a drawn map for reference.html. Nothing here is real data and none of it is app code.
const PEOPLE = {
  asha: { name: "Asha Nair", color: 3 },
  ravi: { name: "Ravi", bg: "#a9cfe0", skin: "#8d5532", hair: "#1c1516", top: "#d98a1f", style: "short" },
  meera: { name: "Meera", bg: "#f2d27a", skin: "#bd7d50", hair: "#3a2020", top: "#8c2f55", style: "bun" },
  tomas: { name: "Tomas Berg", color: 6 },
  lina: { name: "Lina", bg: "#d8c3e6", skin: "#f3cfb3", hair: "#d9a441", top: "#3d7a4e", style: "bob" },
  kofi: { name: "Kofi", color: 1 },
};
const HAIR = {
  short: ["", "M23 34c-2-16 8-22 18-21 12 0 18 8 16 21-3-6-6-9-9-10-8 3-18 2-25 10z"],
  bun: ["M40 4a9 9 0 1 1 0 18 9 9 0 0 1 0-18z", "M23 36c-2-16 7-22 17-22s19 6 17 22c-4-8-9-12-17-12s-13 4-17 12z"],
  bob: ["M20 48c-4-24 6-35 20-35s24 11 20 35c-3 4-8 4-10 2H30c-3 2-8 2-10-2z", "M24 34c4-4 12-6 16-13 3 6 11 8 16 13 0-12-8-17-16-17s-16 5-16 17z"],
};
const initials = (name) => { const w = name.split(" "); return w[0][0] + (w.length > 1 ? w.at(-1)[0] : ""); };
/** Hidden from screen readers: the name always stands next to the face. */
const face = (id, size = "") => {
  const p = PEOPLE[id];
  if (p.color) return `<span class="face ${size} f${p.color}" aria-hidden="true">${initials(p.name)}</span>`;
  const [back, front] = HAIR[p.style];
  return `<svg class="face ${size}" viewBox="0 0 80 80" aria-hidden="true"><rect width="80" height="80" fill="${p.bg}"/>
  <path d="${back}" fill="${p.hair}"/><path d="M8 84c2-18 16-23 32-23s30 5 32 23z" fill="${p.top}"/><path d="M33 50h14v12c-4 5-10 5-14 0z" fill="${p.skin}"/><path d="M33 55c4 4 10 4 14 0v3c-4 4-10 4-14 0z" fill="#0002"/>
  <ellipse cx="40" cy="38" rx="16" ry="19" fill="${p.skin}"/><path d="${front}" fill="${p.hair}"/>
  <circle cx="34" cy="39" r="1.7" fill="#1a1212"/><circle cx="46" cy="39" r="1.7" fill="#1a1212"/><path d="M35 47c3 3 7 3 10 0" fill="none" stroke="#1a1212" stroke-width="1.6" stroke-linecap="round"/></svg>`;
};
const SCENES = [
  ["Morning at the ridge", `<rect width="200" height="150" fill="#f7c79a"/><circle cx="142" cy="58" r="17" fill="#fff0cf"/><path d="M0 92 50 52l38 32 34-22 78 52v36H0z" fill="#c98a86"/><path d="M0 116l62-34 52 30 40-18 46 26v30H0z" fill="#7d5a75"/><path d="M0 134c50-22 130-20 200-6v22H0z" fill="#3b3450"/>`],
  ["Lake view", `<rect width="200" height="150" fill="#a9d6e5"/><path d="M0 74l44-38 34 28 42-40 80 50v14H0z" fill="#5f8ca3"/><path d="M0 78h200v72H0z" fill="#2c7da0"/><path d="M24 92h70M96 108h78M30 124h56" stroke="#a9d6e5" stroke-width="3" stroke-linecap="round"/><path d="M0 150c10-30 40-36 66-30l22 30z" fill="#25503f"/>`],
  ["The long way down", `<rect width="200" height="150" fill="#dbe9c8"/><path d="M0 60c60-30 130-24 200 0v90H0z" fill="#8fb36b"/><path d="M0 92c70-28 140-10 200 6v52H0z" fill="#5d8a4a"/><path d="M118 62c-30 16 34 24-6 44-22 12-34 24-38 44h34c2-18 14-28 32-40 34-24-28-34-10-48z" fill="#f0e2bd"/><path d="M30 104l12-34 12 34zM46 112l12-34 12 34z" fill="#2c5237"/>`],
  ["Last light", `<rect width="200" height="150" fill="#3c3568"/><path d="M0 60h200v90H0z" fill="#b4557a"/><path d="M0 84h200v66H0z" fill="#ee9a6a"/><path d="M0 112l40-26 36 20 50-34 74 42v36H0z" fill="#241f42"/><circle cx="48" cy="28" r="7" fill="#fbe7b2"/>`],
];
const photo = (i) => `<svg class="photo" viewBox="0 0 200 150" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${SCENES[i][0]}">${SCENES[i][1]}</svg>`;
const drawnMap = () => `<svg class="land" viewBox="0 0 390 620" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="390" height="620" fill="var(--m-land)"/>
  <path d="M-20 60c80-50 150-10 170 50s-40 110-90 120-110-20-110-60z" fill="var(--m-wood)"/><path d="M250 380c60-50 160-30 170 40s-50 150-120 140-110-130-50-180z" fill="var(--m-wood)"/>
  <path d="M230 90c60-30 130-10 180-40v220c-50 20-60-20-110-10s-90-20-100-70 0-85 30-100z" fill="var(--m-water)"/><path d="M212 230c-40 60-20 110-70 160s-60 110-50 240" fill="none" stroke="var(--m-water)" stroke-width="13"/>
  <path d="M-10 330c90-10 150 30 210 10s130 0 200-30M150-10c-10 90 40 150 10 230s-30 130 20 200 60 130 40 220" fill="none" stroke="var(--m-edge)" stroke-width="13"/>
  <path d="M-10 330c90-10 150 30 210 10s130 0 200-30M150-10c-10 90 40 150 10 230s-30 130 20 200 60 130 40 220" fill="none" stroke="var(--m-road)" stroke-width="9"/>
  <path d="M20 250c40 20 60 40 60 80M200 340c30 60 80 60 130 50M60 440c40-10 70 0 118 0M260 260c-10 40-30 50-60 80" fill="none" stroke="var(--m-path)" stroke-width="3" stroke-dasharray="7 6"/></svg>`;
const ICONS = {
  photo: "M4 6h16v13H4zM4 16l5-5 4 4 3-3 4 4M15.5 9.5h.01", money: "M3 7h18v11H3zM12 15a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM6 10v5M18 10v5", event: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5",
  map: "M12 21c5-6 7-9 7-12a7 7 0 1 0-14 0c0 3 2 6 7 12zM12 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z", call: "M5 4h4l2 5-2.500 1.500a11 11 0 0 0 5 5L15 13l5 2v4c0 1-1 2-2 2C10 20 4 14 3 6c0-1 1-2 2-2z",
  video: "M3 7h12v10H3zM15 11l6-3v8l-6-3z", mic: "M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3", people: "M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2 20c0-4 3-6 7-6s7 2 7 6M16 4.500a3.500 3.500 0 0 1 0 6M18 14.500c2.500.7 4 2.500 4 5.500",
  home: "M4 11l8-7 8 7v9H4zM10 20v-6h4v6",
  bell: "M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 21h4", back: "M15 5l-7 7 7 7", plus: "M12 5v14M5 12h14", down: "M6 9l6 6 6-6", check: "M5 12l5 5 9-10", person: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-5 4-7 8-7s8 2 8 7", rules: "M4 7h10M18 7h2M4 17h2M10 17h10M16 4.500v5M8 14.500v5", log: "M5 4h14v16H5zM8 9h8M8 13h8M8 17h5",
  flag: "M6 21V4h12l-3 4 3 4H6", x: "M6 6l12 12M18 6L6 18",
};
const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const MEMBERS = [["asha", "Asha Nair (you)", "Owner"], ["ravi", "Ravi", "Shares location"], ["meera", "Meera", "Shares location"], ["tomas", "Tomas Berg", ""], ["lina", "Lina", ""], ["kofi", "Kofi", ""]];
/** name, unit, value now, value here if changed, what the wider rule allows, group */
const RULES = [
  ["Minimum age to join", "years", "18", "", "18 or more"], ["Members in a group", "at most", "20", "12", "up to 20"],
  ["People in one call", "at most", "8", "", "up to 8"], ["Length of a call", "minutes", "60", "30", "up to 60"], ["Photo storage of a group", "GB", "1", "", "up to 1"],
];
const FEATURES = [["Photos", 1], ["Expenses", 1], ["Events", 1], ["Live location", 1], ["Calls", 0]];
/** Draw both themes, one below the other. */
function show(frames) {
  document.body.innerHTML = ["light", "dark"].map((theme) => `<section class="sheet ${theme}" id="${theme}" aria-label="${theme}">`
    + Object.entries(frames).map(([key, draw]) => `<div class="screen ${key}">${draw(theme)}</div>`).join("") + "</section>").join("");
}
