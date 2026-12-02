// Fuentes de modelos 3D gratuitas / de código abierto y ejemplos con descarga directa.

export const MODEL_CATEGORIES = ['Personajes', 'Vehículos', 'Naturaleza', 'Construcción', 'Armas y equipo', 'Muebles', 'Objetos', 'Animación'];
const CATS_KEY = 'egd-model-cats';

export function modelCategories() {
  try {
    const extra = JSON.parse(localStorage.getItem(CATS_KEY) || '[]');
    return [...new Set([...MODEL_CATEGORIES, ...(Array.isArray(extra) ? extra : [])])];
  } catch { return [...MODEL_CATEGORIES]; }
}

export function addModelCategory(name) {
  const c = String(name || '').trim();
  if (!c || modelCategories().includes(c)) return false;
  try { localStorage.setItem(CATS_KEY, JSON.stringify([...modelCategories(), c])); } catch { /* nada */ }
  return true;
}

// Categoría inicial de un modelo recién descargado (se puede cambiar después en la galería).
const CATEGORY_HINTS = [
  ['Personajes', /character|person|human|avatar|rigged|personaje|humano|humanoid|fantasy races/],
  ['Vehículos', /car|vehicle|truck|boat|plane|heli|coche|avion|barco|moto|toy car/],
  ['Naturaleza', /tree|nature|plant|rock|foliage|forest|flower|arbol|pino|nature kit/],
  ['Construcción', /kit|city|building|house|wall|castle|dungeon|ciudad|castillo|muro|edificio/],
  ['Armas y equipo', /sword|weapon|gun|armor|shield|espada|arma|casco/],
  ['Muebles', /chair|table|sofa|furniture|silla|mesa|armchair|arm chair/],
];

export function guessModelCategory(text) {
  const t = String(text || '').toLowerCase();
  for (const [cat, re] of CATEGORY_HINTS) if (re.test(t)) return cat;
  return 'Objetos';
}

// Enlaces para seguir buscando en el navegador cuando los resultados del editor se quedan cortos.
export function modelSearchLinks(query) {
  const q = encodeURIComponent(String(query || '').trim() || 'free 3d model');
  return [
    { icon: '🦊', name: 'Sketchfab', url: `https://sketchfab.com/search?q=${q}&features=downloadable` },
    { icon: '🍕', name: 'Poly Pizza', url: `https://poly.pizza/search/${q}` },
    { icon: '🧰', name: 'Kenney', url: `https://kenney.nl/assets?search=${q}` },
    { icon: '🧸', name: 'Quaternius', url: `https://quaternius.com/?s=${q}` },
    { icon: '🏛️', name: 'Poly Haven', url: `https://polyhaven.com/models?q=${q}` },
    { icon: '🧍', name: 'Mixamo', url: `https://www.mixamo.com/#/?query=${q}` },
    { icon: '🏰', name: 'KayKit', url: 'https://kaykit.itch.io/' },
  ];
}

export function modelWebSearchUrl(query) {
  const q = String(query || '').trim() || 'free 3d model glb';
  return 'https://www.google.com/search?q=' + encodeURIComponent(q + ' free 3d model glb download');
}

// Licencias orientativas: revisa siempre la licencia concreta de cada modelo antes de publicar tu juego.
export const MODEL_SITES = [
  {
    icon: '🧰', name: 'Kenney', license: 'CC0', formats: 'GLB · FBX · OBJ',
    url: 'https://kenney.nl/assets/category:3D',
    desc: 'Kits de juego listos para usar (ciudad, espacio, naturaleza, muebles…). Mismo estilo, sin atribución.',
    search: (q) => `https://kenney.nl/assets?q=${q}`,
  },
  {
    icon: '🧸', name: 'Quaternius', license: 'CC0 / QAL', formats: 'GLB · FBX',
    url: 'https://quaternius.com/',
    desc: 'Packs low poly con personajes y criaturas animadas. Revisa la licencia del pack (algunos usan QAL).',
    search: (q) => `https://quaternius.com/?s=${q}`,
  },
  {
    icon: '🍕', name: 'Poly Pizza', license: 'CC0 / CC BY', formats: 'GLB · FBX',
    url: 'https://poly.pizza/',
    desc: 'Miles de modelos sencillos. La licencia es por modelo: CC0 o CC BY (hay que citar al autor).',
    search: (q) => `https://poly.pizza/search/${q}`,
  },
  {
    icon: '🦊', name: 'Sketchfab', license: 'CC0 / CC BY / …', formats: 'GLB · glTF',
    url: 'https://sketchfab.com/search?features=downloadable',
    desc: 'El catálogo más grande. Filtra por «Downloadable» y mira la licencia de cada modelo (algunos no son comerciales).',
    search: (q) => `https://sketchfab.com/search?q=${q}&features=downloadable`,
  },
  {
    icon: '🏛️', name: 'Poly Haven', license: 'CC0', formats: 'glTF · FBX',
    url: 'https://polyhaven.com/models',
    desc: 'Modelos fotorrealistas, texturas y HDRI. Todo CC0, uso comercial sin atribución.',
    search: (q) => `https://polyhaven.com/models?q=${q}`,
  },
  {
    icon: '🧍', name: 'Mixamo', license: 'Gratis (cuenta Adobe)', formats: 'FBX',
    url: 'https://www.mixamo.com/',
    desc: 'Personajes con esqueleto y animaciones listas para esta sección: FBX binario, T-pose; animaciones «Without Skin».',
  },
  {
    icon: '🏰', name: 'KayKit', license: 'CC0', formats: 'GLB · FBX · OBJ',
    url: 'https://kaykit.itch.io/',
    desc: 'Kits de mazmorras, ciudades y personajes por lo que quieras pagar (0 € válido).',
  },
  {
    icon: '🧪', name: 'Khronos glTF Assets', license: 'CC0 / CC BY', formats: 'GLB',
    url: 'https://github.khronos.org/glTF-Assets/',
    desc: 'Modelos oficiales de prueba de glTF, con vista previa y la licencia de cada uno indicada.',
  },
];

// Modelos con enlace directo a un .glb y licencia CC0 verificada (Khronos glTF Sample Assets).
export const FEATURED_MODELS = [
  { icon: '🚗', name: 'Coche de juguete', license: 'CC0', url: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/ToyCar/glTF-Binary/ToyCar.glb' },
  { icon: '📻', name: 'Altavoz', license: 'CC0', url: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/BoomBox/glTF-Binary/BoomBox.glb' },
  { icon: '🥑', name: 'Aguacate', license: 'CC0', url: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/Avocado/glTF-Binary/Avocado.glb' },
  { icon: '🍾', name: 'Botella de agua', license: 'CC0', url: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/WaterBottle/glTF-Binary/WaterBottle.glb' },
  { icon: '👗', name: 'Vestido de exposición', license: 'CC0', url: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/Corset/glTF-Binary/Corset.glb' },
];
